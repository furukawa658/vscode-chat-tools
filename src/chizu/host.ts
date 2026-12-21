import * as vscode from "vscode";
import { execFile } from "node:child_process";
import { readFileSync, realpathSync, statSync } from "node:fs";
import { createServer, type Server, type Socket } from "node:net";
import { resolve } from "node:path";
import { promisify } from "node:util";
import type { AstExtraction, AstSymbol } from "./ast";
import type { AstCache } from "./cache";
import { changedSymbols, parseUnifiedDiff } from "./diff";
import { findUniqueSymbol, replaceSymbolText } from "./edit";
import { analyzeArchitecture, resolveDependencyGraph } from "./graph";
import { callerNodeKey, extendCallerAncestors, isCallerCycle, relativeWorkspacePath } from "./model";
import { ProjectTreeBuilder } from "./project";
import { asInteger, asString, type BridgeRequest, type BridgeResponse } from "./protocol";
import type { TokenSavingsTracker } from "./token-savings";

interface SerializedSymbol {
  name: string;
  kind: string;
  detail: string;
  startLine: number;
  endLine: number;
  selectionLine: number;
  selectionCharacter: number;
  children: SerializedSymbol[];
}

const execFileAsync = promisify(execFile);

interface CallerNode {
  filePath: string;
  symbolName: string;
  startLine: number;
  endLine: number;
  selectionLine: number;
  selectionCharacter: number;
  callers: CallerNode[];
  cycle?: boolean;
}

function isDocumentSymbol(value: vscode.DocumentSymbol | vscode.SymbolInformation): value is vscode.DocumentSymbol {
  return "children" in value;
}

function serializeAstSymbols(symbols: readonly AstSymbol[]): SerializedSymbol[] {
  return symbols.map((symbol) => ({
    name: symbol.name,
    kind: symbol.kind,
    detail: symbol.signature,
    startLine: symbol.startLine,
    endLine: symbol.endLine,
    selectionLine: symbol.startLine,
    selectionCharacter: 0,
    children: serializeAstSymbols(symbol.children),
  }));
}

function flattenDocumentSymbols(symbols: readonly (vscode.DocumentSymbol | vscode.SymbolInformation)[]): SerializedSymbol[] {
  return symbols.filter(isDocumentSymbol).map((symbol) => ({
    name: symbol.name,
    kind: vscode.SymbolKind[symbol.kind],
    detail: symbol.detail,
    startLine: symbol.range.start.line,
    endLine: symbol.range.end.line,
    selectionLine: symbol.selectionRange.start.line,
    selectionCharacter: symbol.selectionRange.start.character,
    children: flattenDocumentSymbols(symbol.children),
  }));
}

function findNamedSymbol(
  symbols: readonly (vscode.DocumentSymbol | vscode.SymbolInformation)[],
  name: string,
): vscode.DocumentSymbol | undefined {
  for (const symbol of symbols) {
    if (!isDocumentSymbol(symbol)) continue;
    if (symbol.name === name) return symbol;
    const nested = findNamedSymbol(symbol.children, name);
    if (nested) return nested;
  }
  return undefined;
}

function smallestContainingAstSymbol(symbols: readonly AstSymbol[], line: number): AstSymbol | undefined {
  let best: AstSymbol | undefined;
  for (const symbol of symbols) {
    if (line < symbol.startLine || line > symbol.endLine) continue;
    const nested = smallestContainingAstSymbol(symbol.children, line);
    best = nested ?? symbol;
  }
  return best;
}

function smallestContainingSymbol(
  symbols: readonly (vscode.DocumentSymbol | vscode.SymbolInformation)[],
  position: vscode.Position,
): vscode.DocumentSymbol | undefined {
  let best: vscode.DocumentSymbol | undefined;
  for (const symbol of symbols) {
    if (!isDocumentSymbol(symbol) || !symbol.range.contains(position)) continue;
    const nested = smallestContainingSymbol(symbol.children, position);
    const candidate = nested ?? symbol;
    if (!best || candidate.range.start.isAfterOrEqual(best.range.start) && candidate.range.end.isBeforeOrEqual(best.range.end)) {
      best = candidate;
    }
  }
  return best;
}

async function withTimeout<T>(promise: Thenable<T>, milliseconds: number): Promise<{ status: "ready"; value: T } | { status: "timeout" }> {
  return await Promise.race([
    Promise.resolve(promise).then((value) => ({ status: "ready" as const, value })),
    new Promise<{ status: "timeout" }>((resolvePromise) => setTimeout(() => resolvePromise({ status: "timeout" }), milliseconds)),
  ]);
}

function errorCount(uris: readonly vscode.Uri[]): number {
  return uris.reduce((total, uri) => total + vscode.languages.getDiagnostics(uri).filter((diagnostic) => diagnostic.severity === vscode.DiagnosticSeverity.Error).length, 0);
}

async function waitForDiagnostics(uris: readonly vscode.Uri[], timeoutMs = 4_000): Promise<vscode.Diagnostic[]> {
  const keys = new Set(uris.map((uri) => uri.toString()));
  await new Promise<void>((resolvePromise) => {
    let settled = 0;
    const finish = () => {
      clearTimeout(timer);
      listener.dispose();
      resolvePromise();
    };
    const debounce = () => {
      settled += 1;
      clearTimeout(timer);
      timer = setTimeout(finish, settled >= 1 ? 300 : timeoutMs);
    };
    const listener = vscode.languages.onDidChangeDiagnostics((event) => {
      if (event.uris.some((uri) => keys.has(uri.toString()))) debounce();
    });
    let timer = setTimeout(finish, timeoutMs);
  });
  return uris.flatMap((uri) => vscode.languages.getDiagnostics(uri));
}

export class ChizuBridge implements vscode.Disposable {
  private server?: Server;
  private port = 0;
  private readonly sockets = new Set<Socket>();

  constructor(
    private readonly workspaceTokens: ReadonlyMap<string, string>,
    private readonly workspaceRoots: string[],
    private readonly astCache: AstCache,
    private readonly isAstSupported: (filePath: string) => boolean,
    private readonly tokenSavings?: TokenSavingsTracker,
    private readonly onTokenSavingsError?: (error: unknown) => void,
  ) {}

  async start(): Promise<number> {
    this.server = createServer((socket) => this.onConnection(socket));
    await new Promise<void>((resolvePromise, reject) => {
      this.server!.once("error", reject);
      this.server!.listen(0, "127.0.0.1", () => resolvePromise());
    });
    const address = this.server.address();
    if (!address || typeof address === "string") throw new Error("RepoMap MCP bridge did not bind to a TCP port");
    this.port = address.port;
    return this.port;
  }

  dispose(): void {
    for (const socket of this.sockets) socket.destroy();
    this.sockets.clear();
    this.server?.close();
  }

  private onConnection(socket: Socket): void {
    this.sockets.add(socket);
    socket.setEncoding("utf8");
    let buffer = "";
    socket.on("data", (chunk: string) => {
      buffer += chunk;
      let newline = buffer.indexOf("\n");
      while (newline >= 0) {
        const raw = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (raw) void this.respond(socket, raw);
        newline = buffer.indexOf("\n");
      }
    });
    socket.on("close", () => this.sockets.delete(socket));
    socket.on("error", () => this.sockets.delete(socket));
  }

  private async respond(socket: Socket, raw: string): Promise<void> {
    let request: BridgeRequest | undefined;
    try {
      request = JSON.parse(raw) as BridgeRequest;
      const workspaceRoot = this.validWorkspaceRoot(request.workspaceRoot);
      if (request.token !== this.workspaceTokens.get(workspaceRoot)) {
        throw new Error("RepoMap MCP bridge token is invalid");
      }
      const result = await this.handle(workspaceRoot, request.method, request.params ?? {});
      await this.tokenSavings?.recordToolSavings(request.method, workspaceRoot, request.params ?? {}, result)
        .catch((error: unknown) => this.onTokenSavingsError?.(error));
      const response: BridgeResponse = { id: request.id, ok: true, result };
      socket.write(`${JSON.stringify(response)}\n`);
    } catch (error: unknown) {
      const response: BridgeResponse = {
        id: request?.id ?? "unknown",
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
      socket.write(`${JSON.stringify(response)}\n`);
    }
  }

  private validWorkspaceRoot(workspaceRoot: string): string {
    const requested = realpathSync.native(workspaceRoot);
    const match = this.workspaceRoots.find((root) => realpathSync.native(root) === requested);
    if (!match) throw new Error("Requested workspace is not open in VS Code");
    return match;
  }

  private physicalFile(workspaceRoot: string, filePath: string): { absolutePath: string; relativePath: string } {
    const absoluteRoot = realpathSync.native(workspaceRoot);
    const absolutePath = realpathSync.native(filePath);
    return {
      absolutePath,
      relativePath: relativeWorkspacePath(absoluteRoot, absolutePath),
    };
  }

  private workspaceFile(workspaceRoot: string, filePath: string): vscode.Uri {
    const relativePath = asString(filePath, "filePath");
    if (relativePath.startsWith("/") || /^[A-Za-z]:[\\/]/.test(relativePath)) {
      throw new Error("filePath must be workspace-relative");
    }
    const requestedPath = resolve(workspaceRoot, relativePath);
    return vscode.Uri.file(this.physicalFile(workspaceRoot, requestedPath).absolutePath);
  }

  private async astForFile(workspaceRoot: string, uri: vscode.Uri): Promise<AstExtraction> {
    const absolutePath = this.physicalFile(workspaceRoot, uri.fsPath).absolutePath;
    const openDocument = vscode.workspace.textDocuments.find((document) => document.uri.fsPath === absolutePath);
    if (openDocument) {
      return await this.astCache.get(absolutePath, `doc:${openDocument.version}`, openDocument.getText());
    }
    const source = readFileSync(absolutePath, "utf8");
    const stamp = statSync(absolutePath).mtimeMs;
    return await this.astCache.get(absolutePath, `disk:${stamp}`, source);
  }

  private async handle(workspaceRoot: string, method: BridgeRequest["method"], params: Record<string, unknown>): Promise<unknown> {
    switch (method) {
      case "get_project_tree": return await this.getProjectTree(workspaceRoot, params);
      case "get_symbol_tree": return await this.getSymbolTree(workspaceRoot, params);
      case "read_file_range": return await this.readFileRange(workspaceRoot, params);
      case "find_symbol_callers": return await this.findSymbolCallers(workspaceRoot, params);
      case "analyze_diff_impact": return await this.analyzeDiffImpact(workspaceRoot, params);
      case "check_architecture_health": return await this.checkArchitectureHealth(workspaceRoot, params);
      case "get_symbol_type_context": return await this.getSymbolTypeContext(workspaceRoot, params);
      case "replace_symbol_body": return await this.replaceSymbolBody(workspaceRoot, params);
      case "rename_symbol_safely": return await this.renameSymbolSafely(workspaceRoot, params);
      case "get_diagnostics": return { diagnostics: this.diagnosticSummary(vscode.workspace.textDocuments.map((document) => document.uri)) };
      default: throw new Error(`Unsupported RepoMap MCP bridge method: ${String(method)}`);
    }
  }

  private async getProjectTree(workspaceRoot: string, params: Record<string, unknown>): Promise<unknown> {
    if (params.exclude !== undefined) {
      throw new Error("exclude is not supported; RepoMap MCP reads hierarchical .gitignore rules instead");
    }
    const maxDepth = asInteger(params.maxDepth ?? 6, "maxDepth", 1, 12);
    const maxFiles = asInteger(params.maxFiles ?? 2_000, "maxFiles", 1, 10_000);
    const includeSymbols = params.includeSymbols === undefined ? true : Boolean(params.includeSymbols);
    const symbolDepth = params.symbolDepth === 1 ? 1 : 2;
    const subDir = typeof params.subDir === "string" ? params.subDir : undefined;
    const result = await new ProjectTreeBuilder(workspaceRoot, this.astCache, this.isAstSupported).build({
      maxDepth,
      maxFiles,
      includeSymbols,
      symbolDepth,
      subDir,
    });
    const graph = resolveDependencyGraph(result.dependencies, result.files);
    const analysis = analyzeArchitecture(graph);
    return {
      workspaceRoot,
      ...result,
      maxFiles,
      ast: "tree-sitter",
      ignore: "hierarchical-gitignore",
      importantFiles: analysis.rankings.slice(0, 50),
    };
  }

  private async getSymbolTree(workspaceRoot: string, params: Record<string, unknown>): Promise<unknown> {
    const uri = this.workspaceFile(workspaceRoot, asString(params.filePath, "filePath"));
    const document = await vscode.workspace.openTextDocument(uri);
    let astStatus: AstExtraction["status"] = "unsupported";
    let astSymbols: SerializedSymbol[] = [];
    let hasSyntaxErrors = false;
    if (this.isAstSupported(uri.fsPath)) {
      const ast = await this.astForFile(workspaceRoot, uri);
      astStatus = ast.status;
      hasSyntaxErrors = ast.hasSyntaxErrors;
      astSymbols = serializeAstSymbols(ast.symbols);
    }
    const result = await withTimeout(
      vscode.commands.executeCommand<(vscode.DocumentSymbol | vscode.SymbolInformation)[] | undefined>("vscode.executeDocumentSymbolProvider", uri),
      8_000,
    );
    const lspSymbols = result.status === "ready" && result.value ? flattenDocumentSymbols(result.value) : [];
    return {
      filePath: this.physicalFile(workspaceRoot, uri.fsPath).relativePath,
      languageId: document.languageId,
      astStatus,
      languageServiceStatus: result.status === "ready" ? (result.value ? "ready" : "unavailable") : "timeout",
      hasSyntaxErrors,
      symbols: astSymbols.length > 0 ? astSymbols : lspSymbols,
      fallbackSource: astSymbols.length > 0 ? "tree-sitter" : "language-service",
    };
  }

  private async readFileRange(workspaceRoot: string, params: Record<string, unknown>): Promise<unknown> {
    const uri = this.workspaceFile(workspaceRoot, asString(params.filePath, "filePath"));
    const startLine = asInteger(params.startLine, "startLine", 0, 1_000_000);
    const endLine = asInteger(params.endLine, "endLine", 0, 1_000_000);
    if (endLine < startLine) throw new Error("endLine must be greater than or equal to startLine");
    if (endLine - startLine + 1 > 400) throw new Error("RepoMap MCP reads at most 400 lines per request");
    const document = await vscode.workspace.openTextDocument(uri);
    if (startLine >= document.lineCount) throw new Error("startLine is outside the document");
    const finalLine = Math.min(endLine, document.lineCount - 1);
    const range = new vscode.Range(startLine, 0, finalLine, document.lineAt(finalLine).text.length);
    return {
      filePath: this.physicalFile(workspaceRoot, uri.fsPath).relativePath,
      startLine,
      endLine: finalLine,
      content: document.getText(range),
      truncatedAtDocumentEnd: finalLine < endLine,
    };
  }

  private async findSymbolCallers(workspaceRoot: string, params: Record<string, unknown>): Promise<unknown> {
    const uri = this.workspaceFile(workspaceRoot, asString(params.filePath, "filePath"));
    const symbolName = asString(params.symbolName, "symbolName");
    const depth = asInteger(params.depth ?? 2, "depth", 1, 5);
    const maxNodes = asInteger(params.maxNodes ?? 80, "maxNodes", 1, 200);
    const document = await vscode.workspace.openTextDocument(uri);
    const symbolsResult = await withTimeout(
      vscode.commands.executeCommand<(vscode.DocumentSymbol | vscode.SymbolInformation)[] | undefined>("vscode.executeDocumentSymbolProvider", uri),
      8_000,
    );
    if (symbolsResult.status === "timeout" || !symbolsResult.value) {
      return { languageServiceStatus: symbolsResult.status, symbolName, callers: [], warnings: ["The document symbol provider did not finish in time."] };
    }
    const target = findNamedSymbol(symbolsResult.value, symbolName);
    if (!target) return { languageServiceStatus: "ready", symbolName, callers: [], warnings: [`Symbol not found: ${symbolName}`] };

    const root: CallerNode = {
      filePath: this.physicalFile(workspaceRoot, uri.fsPath).relativePath,
      symbolName: target.name,
      startLine: target.range.start.line,
      endLine: target.range.end.line,
      selectionLine: target.selectionRange.start.line,
      selectionCharacter: target.selectionRange.start.character,
      callers: [],
    };
    const rootAncestors = new Set<string>([callerNodeKey(root.filePath, { line: root.selectionLine, character: root.selectionCharacter })]);
    let nodeCount = 1;
    let truncated = false;
    let referenceStatus: "ready" | "timeout" = "ready";

    const expand = async (node: CallerNode, remainingDepth: number, targetUri: vscode.Uri, position: vscode.Position, ancestors: Set<string>): Promise<void> => {
      if (remainingDepth <= 0 || nodeCount >= maxNodes) return;
      const references = await withTimeout(
        vscode.commands.executeCommand<vscode.Location[]>("vscode.executeReferenceProvider", targetUri, position),
        8_000,
      );
      if (references.status === "timeout") {
        referenceStatus = "timeout";
        return;
      }
      for (const reference of references.value) {
        if (nodeCount >= maxNodes) {
          truncated = true;
          return;
        }
        if (reference.uri.scheme !== "file") continue;
        let callerDocument: vscode.TextDocument;
        let callerFile: { absolutePath: string; relativePath: string };
        try {
          callerFile = this.physicalFile(workspaceRoot, reference.uri.fsPath);
          callerDocument = await vscode.workspace.openTextDocument(vscode.Uri.file(callerFile.absolutePath));
        } catch {
          continue;
        }
        let callerSymbolName = "<top-level>";
        let callerStartLine = reference.range.start.line;
        let callerEndLine = reference.range.end.line;
        let selection = reference.range.start;
        if (this.isAstSupported(callerDocument.uri.fsPath)) {
          const ast = await this.astForFile(workspaceRoot, callerDocument.uri);
          const astSymbol = smallestContainingAstSymbol(ast.symbols, reference.range.start.line);
          if (astSymbol) {
            callerSymbolName = astSymbol.name;
            callerStartLine = astSymbol.startLine;
            callerEndLine = astSymbol.endLine;
            selection = new vscode.Position(astSymbol.startLine, 0);
          }
        } else {
          const callerSymbolsResult = await withTimeout(
            vscode.commands.executeCommand<(vscode.DocumentSymbol | vscode.SymbolInformation)[] | undefined>("vscode.executeDocumentSymbolProvider", callerDocument.uri),
            5_000,
          );
          if (callerSymbolsResult.status === "timeout") referenceStatus = "timeout";
          const callerSymbol = callerSymbolsResult.status === "ready" && callerSymbolsResult.value
            ? smallestContainingSymbol(callerSymbolsResult.value, reference.range.start)
            : undefined;
          if (callerSymbol) {
            callerSymbolName = callerSymbol.name;
            callerStartLine = callerSymbol.range.start.line;
            callerEndLine = callerSymbol.range.end.line;
            selection = callerSymbol.selectionRange.start;
          }
        }
        const filePath = callerFile.relativePath;
        const key = callerNodeKey(filePath, { line: selection.line, character: selection.character });
        const currentKey = callerNodeKey(node.filePath, { line: node.selectionLine, character: node.selectionCharacter });
        if (key === currentKey) continue;
        const cycle = isCallerCycle(ancestors, key);
        const caller: CallerNode = {
          filePath,
          symbolName: callerSymbolName,
          startLine: callerStartLine,
          endLine: callerEndLine,
          selectionLine: selection.line,
          selectionCharacter: selection.character,
          callers: [],
          ...(cycle ? { cycle: true } : {}),
        };
        node.callers.push(caller);
        nodeCount += 1;
        if (cycle) continue;
        if (remainingDepth > 1) {
          await expand(caller, remainingDepth - 1, callerDocument.uri, selection, extendCallerAncestors(ancestors, key));
        }
      }
    };

    await expand(root, depth, uri, target.selectionRange.start, rootAncestors);
    return {
      languageServiceStatus: referenceStatus,
      target: { filePath: root.filePath, symbolName: root.symbolName },
      depth,
      maxNodes,
      nodeCount,
      truncated,
      callers: root.callers,
    };
  }

  private async getSymbolTypeContext(workspaceRoot: string, params: Record<string, unknown>): Promise<unknown> {
    const uri = this.workspaceFile(workspaceRoot, asString(params.filePath, "filePath"));
    const symbolName = asString(params.symbolName, "symbolName");
    const document = await vscode.workspace.openTextDocument(uri);
    const ast = await this.astForFile(workspaceRoot, uri);
    const symbol = findUniqueSymbol(ast.symbols, symbolName);
    const typeNames = [...new Set(symbol.signature.match(/\b[A-Z][A-Za-z0-9_]*\b/g) ?? [])].filter((name) => !["Promise", "Task", "List", "Array", "Record", "Result"].includes(name));
    const definitions: Array<Record<string, unknown>> = [];
    for (const typeName of typeNames) {
      let foundPosition: vscode.Position | undefined;
      for (let line = symbol.startLine; line <= Math.min(symbol.endLine, symbol.startLine + 6); line += 1) {
        const column = document.lineAt(line).text.indexOf(typeName);
        if (column >= 0) {
          foundPosition = new vscode.Position(line, column);
          break;
        }
      }
      if (!foundPosition) continue;
      const locations = await vscode.commands.executeCommand<Array<vscode.Location | vscode.LocationLink>>("vscode.executeTypeDefinitionProvider", uri, foundPosition);
      for (const location of locations ?? []) {
        const definitionUri = "targetUri" in location ? location.targetUri : location.uri;
        const range = "targetRange" in location ? location.targetRange : location.range;
        try {
          const definitionDocument = await vscode.workspace.openTextDocument(definitionUri);
          const endLine = Math.min(range.end.line, range.start.line + 79, definitionDocument.lineCount - 1);
          definitions.push({
            typeName,
            filePath: definitionUri.scheme === "file" ? this.physicalFile(workspaceRoot, definitionUri.fsPath).relativePath : definitionUri.toString(),
            startLine: range.start.line,
            endLine,
            content: definitionDocument.getText(new vscode.Range(range.start.line, 0, endLine, definitionDocument.lineAt(endLine).text.length)),
          });
        } catch {}
      }
    }
    return { filePath: relativeWorkspacePath(workspaceRoot, uri.fsPath), symbolName, signature: symbol.signature, definitions };
  }

  private diagnosticSummary(uris: readonly vscode.Uri[]): Array<Record<string, unknown>> {
    return uris.flatMap((uri) => vscode.languages.getDiagnostics(uri).map((diagnostic) => ({
      filePath: uri.scheme === "file" ? uri.fsPath : uri.toString(),
      line: diagnostic.range.start.line,
      character: diagnostic.range.start.character,
      severity: vscode.DiagnosticSeverity[diagnostic.severity],
      message: diagnostic.message,
      source: diagnostic.source ?? null,
    })));
  }

  private async replaceSymbolBody(workspaceRoot: string, params: Record<string, unknown>): Promise<unknown> {
    const uri = this.workspaceFile(workspaceRoot, asString(params.filePath, "filePath"));
    const symbolName = asString(params.symbolName, "symbolName");
    const replacement = asString(params.replacement, "replacement");
    const apply = params.apply === true;
    const document = await vscode.workspace.openTextDocument(uri);
    const ast = await this.astForFile(workspaceRoot, uri);
    const symbol = findUniqueSymbol(ast.symbols, symbolName);
    const replaced = replaceSymbolText(document.getText(), ast.symbols, symbolName, replacement);
    if (!apply) {
      return { applied: false, filePath: relativeWorkspacePath(workspaceRoot, uri.fsPath), symbolName, range: { startLine: symbol.startLine, endLine: symbol.endLine }, preview: replaced.text };
    }
    if (!vscode.workspace.getConfiguration("chizu", uri).get<boolean>("allowEdits", false)) {
      throw new Error("RepoMap MCP edits are disabled. Enable chizu.allowEdits after reviewing the preview.");
    }
    const original = document.getText();
    const baselineErrors = errorCount([uri]);
    const edit = new vscode.WorkspaceEdit();
    edit.replace(uri, new vscode.Range(document.positionAt(replaced.startIndex), document.positionAt(replaced.oldEndIndex)), replacement);
    if (!await vscode.workspace.applyEdit(edit)) throw new Error("VS Code rejected the symbol edit");
    this.astCache.invalidate(uri.fsPath);
    await waitForDiagnostics([uri]);
    const checkedAst = await this.astForFile(workspaceRoot, uri);
    const diagnostics = await vscode.languages.getDiagnostics(uri);
    const newErrors = diagnostics.filter((diagnostic) => diagnostic.severity === vscode.DiagnosticSeverity.Error).length;
    if (checkedAst.hasSyntaxErrors || newErrors > baselineErrors) {
      const rollback = new vscode.WorkspaceEdit();
      rollback.replace(uri, new vscode.Range(0, 0, document.lineCount - 1, document.lineAt(document.lineCount - 1).text.length), original);
      await vscode.workspace.applyEdit(rollback);
      this.astCache.invalidate(uri.fsPath);
      return { applied: false, rolledBack: true, reason: checkedAst.hasSyntaxErrors ? "syntax-error" : "new-diagnostics", diagnostics: this.diagnosticSummary([uri]) };
    }
    return { applied: true, rolledBack: false, filePath: relativeWorkspacePath(workspaceRoot, uri.fsPath), symbolName, syntaxStatus: checkedAst.hasSyntaxErrors ? "invalid" : "valid", diagnostics: this.diagnosticSummary([uri]) };
  }

  private async renameSymbolSafely(workspaceRoot: string, params: Record<string, unknown>): Promise<unknown> {
    const uri = this.workspaceFile(workspaceRoot, asString(params.filePath, "filePath"));
    const line = asInteger(params.line, "line", 0, 1_000_000);
    const character = asInteger(params.character, "character", 0, 10_000);
    const newName = asString(params.newName, "newName");
    const apply = params.apply === true;
    const edit = await vscode.commands.executeCommand<vscode.WorkspaceEdit | undefined>("vscode.executeDocumentRenameProvider", uri, new vscode.Position(line, character), newName);
    if (!edit) return { applied: false, status: "unavailable", files: [] };
    const entries = edit.entries();
    const files = entries.map(([entryUri, edits]) => ({ filePath: entryUri.scheme === "file" ? relativeWorkspacePath(workspaceRoot, entryUri.fsPath) : entryUri.toString(), editCount: edits.length }));
    if (!apply) return { applied: false, files, status: "preview" };
    if (!vscode.workspace.getConfiguration("chizu", uri).get<boolean>("allowEdits", false)) {
      throw new Error("RepoMap MCP edits are disabled. Enable chizu.allowEdits after reviewing the preview.");
    }
    const uris = entries.map(([entryUri]) => entryUri);
    const documents = await Promise.all(uris.map((entryUri) => vscode.workspace.openTextDocument(entryUri)));
    const originals = documents.map((document) => ({ uri: document.uri, text: document.getText() }));
    const baselineErrors = errorCount(uris);
    if (!await vscode.workspace.applyEdit(edit)) throw new Error("VS Code rejected the rename edit");
    for (const entryUri of uris) this.astCache.invalidate(entryUri.fsPath);
    await waitForDiagnostics(uris);
    if (errorCount(uris) > baselineErrors) {
      const rollback = new vscode.WorkspaceEdit();
      for (const original of originals) {
        const current = await vscode.workspace.openTextDocument(original.uri);
        rollback.replace(original.uri, new vscode.Range(0, 0, current.lineCount - 1, current.lineAt(current.lineCount - 1).text.length), original.text);
      }
      await vscode.workspace.applyEdit(rollback);
      for (const entryUri of uris) this.astCache.invalidate(entryUri.fsPath);
      return { applied: false, rolledBack: true, reason: "new-diagnostics", files, diagnostics: this.diagnosticSummary(uris) };
    }
    return { applied: true, rolledBack: false, files, diagnostics: this.diagnosticSummary(uris) };
  }

  private async analyzeDiffImpact(workspaceRoot: string, params: Record<string, unknown>): Promise<unknown> {
    const depth = asInteger(params.depth ?? 2, "depth", 1, 5);
    const maxNodes = asInteger(params.maxNodes ?? 80, "maxNodes", 1, 200);
    let diff = "";
    try {
      const result = await execFileAsync("git", ["-C", workspaceRoot, "diff", "--no-ext-diff", "--unified=0", "HEAD", "--"], { maxBuffer: 8 * 1024 * 1024 });
      diff = result.stdout;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      return { status: "unavailable", warnings: [message], changes: [] };
    }
    const hunks = parseUnifiedDiff(diff);
    const changes: Array<Record<string, unknown>> = [];
    const byFile = new Map<string, ReturnType<typeof parseUnifiedDiff>>();
    for (const hunk of hunks) {
      const list = byFile.get(hunk.filePath) ?? [];
      list.push(hunk);
      byFile.set(hunk.filePath, list);
    }
    for (const [filePath, fileHunks] of byFile) {
      let uri: vscode.Uri;
      try {
        uri = this.workspaceFile(workspaceRoot, filePath);
      } catch {
        changes.push({ filePath, status: "unavailable", warnings: ["Changed file is missing or outside the workspace"], impacts: [] });
        continue;
      }
      if (!this.isAstSupported(uri.fsPath)) {
        changes.push({ filePath, status: "unsupported-language", warnings: ["No Tree-sitter grammar is available"], impacts: [] });
        continue;
      }
      const ast = await this.astForFile(workspaceRoot, uri);
      const symbols = changedSymbols(ast.symbols, fileHunks);
      const impacts = [];
      for (const symbol of symbols) {
        const impact = await this.findSymbolCallers(workspaceRoot, { filePath, symbolName: symbol.name, depth, maxNodes });
        impacts.push({ symbol: symbol.name, startLine: symbol.startLine, endLine: symbol.endLine, impact });
      }
      changes.push({ filePath, status: ast.hasSyntaxErrors ? "syntax-error" : "ready", hunks: fileHunks, symbols: symbols.map((symbol) => symbol.name), impacts });
    }
    return { status: "ready", hunkCount: hunks.length, changes };
  }

  private async checkArchitectureHealth(workspaceRoot: string, params: Record<string, unknown>): Promise<unknown> {
    const rules = Array.isArray(params.layerRules) ? params.layerRules : [];
    const layerRules = rules.map((rule) => {
      if (typeof rule !== "object" || rule === null) throw new Error("layerRules entries must be objects");
      const value = rule as { from?: unknown; disallowTo?: unknown };
      return {
        from: asString(value.from, "layerRules.from"),
        disallowTo: Array.isArray(value.disallowTo) ? value.disallowTo.map((pattern) => asString(pattern, "layerRules.disallowTo")) : [],
      };
    });
    const project = await new ProjectTreeBuilder(workspaceRoot, this.astCache, this.isAstSupported).build({ maxFiles: 10_000, maxDepth: 20, includeSymbols: false });
    const graph = resolveDependencyGraph(project.dependencies, project.files);
    const analysis = analyzeArchitecture(graph, layerRules);
    return {
      fileCount: project.files.length,
      edgeCount: [...graph.values()].reduce((sum, targets) => sum + targets.size, 0),
      ...analysis,
    };
  }
}
