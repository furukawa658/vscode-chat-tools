import * as vscode from "vscode";
import { randomBytes } from "node:crypto";
import { basename, dirname, extname, isAbsolute, relative, resolve, sep } from "node:path";
import { matchesImageSignature, supportedImageExtension } from "./clipboard";
import { exportHtml, exportPdf, exportPng, readExportImageAssets, saveMermaidImage } from "./document-export";
import { computeLineHunks, externalBlockChanges, ExternalBlockChange, hunkOverlapsBlock, LineHunk } from "./git-diff";
import { normalizeTableLayout, TableLayoutState } from "./table-layout";
import { minimalTextReplacement, parseLocalCodeReference, sanitizeMermaidOutput } from "./output";
import { normalizeZoom } from "./theme";
import { FastmdBlock, FastmdCore, SessionBlockDiff } from "./wasm";

export type SessionBaselineMode = "unsaved" | "session";

interface FastmdRenderMetrics {
  parseMilliseconds: number;
  renderMilliseconds: number;
}

interface CachedBlocks {
  version: number;
  blocks: FastmdBlock[];
}

interface FastmdInitialState {
  revision: number;
  blocks: FastmdBlock[];
  zoom: number;
  tableLayouts: Record<string, TableLayoutState>;
  gitHunks: LineHunk[];
  sessionDiffs: SessionBlockDiff[];
  sessionDiffMode: SessionBaselineMode;
  hasAutoSave: boolean;
}

interface GitRepository {
  rootUri: vscode.Uri;
  show(ref: string, path: string): Promise<string>;
}

interface GitApi {
  getRepository(resource: vscode.Uri): GitRepository | undefined;
}

interface LanguageModelLike {
  id?: string;
  family?: string;
  sendRequest(messages: unknown[], options?: unknown, token?: vscode.CancellationToken): Promise<{ text: AsyncIterable<string> }>;
}

interface LanguageModelRuntime {
  selectChatModels(): Promise<LanguageModelLike[]>;
}

interface FastmdState {
  revision: number;
  applying: boolean;
  rendered: boolean;
  parseMilliseconds: number;
  renderMilliseconds: number;
  renderedWaiters: Set<(metrics: FastmdRenderMetrics) => void>;
  benchmarkWaiters: Set<() => void>;
  panel: vscode.WebviewPanel;
  lastBlocks: FastmdBlock[];
  sessionBaselineMarkdown: string;
  lastSavedMarkdown: string;
  sessionDiffMode: SessionBaselineMode;
  latestSessionDiffs: SessionBlockDiff[];
  sessionDiffTimer?: NodeJS.Timeout;
}

class FastmdEditorProvider implements vscode.CustomTextEditorProvider {
  readonly viewType = "fastmd.editor";
  private static readonly zoomStateKey = "fastmd.defaultZoom";
  private core: FastmdCore | undefined;

  private tableStateKey(document: vscode.TextDocument): string {
    return `fastmd.tableLayouts:${document.uri.toString()}`;
  }
  private readonly corePromise: Promise<FastmdCore>;
  private readonly states = new Map<string, FastmdState>();
  private readonly blockCache = new Map<string, CachedBlocks>();

  constructor(private readonly context: vscode.ExtensionContext) {
    this.corePromise = FastmdCore.load(context.extensionUri.fsPath);
  }

  async resolveCustomTextEditor(document: vscode.TextDocument, webviewPanel: vscode.WebviewPanel): Promise<void> {
    const webview = webviewPanel.webview;
    webview.options = {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.joinPath(this.context.extensionUri, "dist"),
        vscode.Uri.file(dirname(document.uri.fsPath)),
      ],
    };
    const key = document.uri.toString();
    const state: FastmdState = {
      revision: document.version,
      applying: false,
      rendered: false,
      parseMilliseconds: 0,
      renderMilliseconds: 0,
      renderedWaiters: new Set(),
      benchmarkWaiters: new Set(),
      panel: webviewPanel,
      lastBlocks: [],
      sessionBaselineMarkdown: document.getText(),
      lastSavedMarkdown: document.getText(),
      sessionDiffMode: this.hasAutoSave() ? "session" : "unsaved",
      latestSessionDiffs: [],
    };
    this.states.set(key, state);
    webviewPanel.onDidDispose(() => {
      if (this.states.get(key) === state) this.states.delete(key);
    });

    const disposables: vscode.Disposable[] = [];
    disposables.push(webview.onDidReceiveMessage(async (message: unknown) => this.handleMessage(document, state, message)));
    const documentChange = vscode.workspace.onDidChangeTextDocument((event) => {
      if (event.document !== document || state.applying) return;
      void this.sendDocument(document, state, "documentChanged");
      this.scheduleSessionDiff(document, state);
    });
    const documentSave = vscode.workspace.onDidSaveTextDocument((savedDocument) => {
      if (savedDocument !== document) return;
      state.lastSavedMarkdown = savedDocument.getText();
      this.scheduleSessionDiff(savedDocument, state);
    });
    disposables.push(documentChange, documentSave);
    let diskRefreshTimer: NodeJS.Timeout | undefined;
    if (document.uri.scheme === "file") {
      const watcher = vscode.workspace.createFileSystemWatcher(
        new vscode.RelativePattern(dirname(document.uri.fsPath), basename(document.uri.fsPath)),
      );
      const queueDiskRefresh = (): void => {
        if (diskRefreshTimer) clearTimeout(diskRefreshTimer);
        diskRefreshTimer = setTimeout(() => {
          diskRefreshTimer = undefined;
          void this.refreshDocumentFromDisk(document, state, "documentChanged");
        }, 120);
      };
      disposables.push(watcher, watcher.onDidChange(queueDiskRefresh), watcher.onDidCreate(queueDiskRefresh));
    }
    webviewPanel.onDidDispose(() => {
      if (diskRefreshTimer) clearTimeout(diskRefreshTimer);
      if (state.sessionDiffTimer) clearTimeout(state.sessionDiffTimer);
      vscode.Disposable.from(...disposables).dispose();
    });

    try {
      const initialState = await this.createInitialState(document, state);
      webview.html = this.renderHtml(webview, initialState);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      webview.html = this.renderHtml(webview, undefined, detail);
    }
  }

  private async handleMessage(document: vscode.TextDocument, state: FastmdState, raw: unknown): Promise<void> {
    if (!raw || typeof raw !== "object") return;
    const message = raw as {
      type?: string;
      blocks?: FastmdBlock[];
      blockPatches?: Array<{ index: number; block: FastmdBlock }>;
      revision?: number;
      editGeneration?: number;
      renderMilliseconds?: number;
      zoom?: number;
      tableIndex?: number;
      columnCount?: number;
      layout?: TableLayoutState;
      mimeType?: string;
      bytes?: number[];
      blockIndex?: number;
      relativePath?: string;
      svg?: string;
      mode?: SessionBaselineMode;
      requestId?: string;
      markdown?: string;
      relativePaths?: string[];
      format?: "html" | "pdf" | "png";
      html?: string;
      data?: string;
    };
    if (message.type === "reload") {
      await this.refreshDocumentFromDisk(document, state, "documentReloaded", true);
      return;
    }
    if (message.type === "prepareExport" && typeof message.requestId === "string") {
      const relativePaths = Array.isArray(message.relativePaths)
        ? message.relativePaths.filter((value): value is string => typeof value === "string").slice(0, 500)
        : [];
      try {
        const assets = await readExportImageAssets(document.uri, relativePaths);
        const styles = Buffer.from(await vscode.workspace.fs.readFile(
          vscode.Uri.joinPath(this.context.extensionUri, "dist", "webview.css"),
        )).toString("utf8");
        await state.panel.webview.postMessage({ type: "exportAssetsReady", requestId: message.requestId, assets, styles });
      } catch (error) {
        await state.panel.webview.postMessage({
          type: "exportAssetsFailed",
          requestId: message.requestId,
          detail: error instanceof Error ? error.message : String(error),
        });
      }
      return;
    }
    if (message.type === "exportDocument") {
      if (typeof message.html !== "string" || message.html.length > 50_000_000) {
        await state.panel.webview.postMessage({
          type: "exportFailed",
          detail: "The generated document is too large to export.",
        });
        return;
      }
      if (message.format === "html") {
        if (!await exportHtml(message.html, document.uri)) {
          await state.panel.webview.postMessage({ type: "exportFailed", detail: "Fastmd could not save the HTML file." });
        }
      } else if (message.format === "pdf" && !await exportPdf(message.html, document.uri)) {
        await state.panel.webview.postMessage({ type: "exportPdfFallback" });
      } else if (message.format === "png" && !await exportPng(message.html, document.uri)) {
        await state.panel.webview.postMessage({ type: "exportFailed", detail: "Fastmd could not find a system browser for PNG export." });
      } else if (message.format !== "pdf" && message.format !== "png") {
        await state.panel.webview.postMessage({ type: "exportFailed", detail: "Unsupported export format." });
      }
      return;
    }
    if ((message.type === "copySelectedBlocks" || message.type === "cutSelectedBlocks") && Array.isArray(message.blocks)) {
      try {
        if (!this.core) throw new Error("Fastmd is still loading.");
        const markdown = this.core.blocksToMarkdown(message.blocks);
        await vscode.env.clipboard.writeText(markdown);
        await state.panel.webview.postMessage({
          type: "clipboardWriteResult",
          requestId: message.requestId,
          action: message.type === "cutSelectedBlocks" ? "cut" : "copy",
          markdown,
          success: true,
        });
      } catch (error) {
        await state.panel.webview.postMessage({
          type: "clipboardWriteResult",
          requestId: message.requestId,
          action: message.type === "cutSelectedBlocks" ? "cut" : "copy",
          success: false,
          detail: error instanceof Error ? error.message : String(error),
        });
      }
      return;
    }
    if (message.type === "parseClipboardBlocks") {
      try {
        if (!this.core) throw new Error("Fastmd is still loading.");
        const markdown = typeof message.markdown === "string"
          ? message.markdown
          : await vscode.env.clipboard.readText();
        if (markdown.length > 10_000_000) throw new Error("Clipboard content is too large to paste as blocks.");
        await state.panel.webview.postMessage({
          type: "clipboardBlocksParsed",
          requestId: message.requestId,
          blocks: this.core.markdownToBlocks(markdown),
          blockIndex: message.blockIndex,
        });
      } catch (error) {
        await state.panel.webview.postMessage({
          type: "clipboardBlocksParseFailed",
          requestId: message.requestId,
          detail: error instanceof Error ? error.message : String(error),
        });
      }
      return;
    }
    if (message.type === "openLocalLink" && typeof message.relativePath === "string") {
      await this.openLocalLink(document, message.relativePath);
      return;
    }
    if (message.type === "saveMermaidPng") {
      if (typeof message.data !== "string" || message.data.length > 30_000_000) {
        await state.panel.webview.postMessage({ type: "mermaidPngSaveResult", result: "failed" });
        return;
      }
      const result = await saveMermaidImage(document.uri, "png", message.data, message.blockIndex);
      await state.panel.webview.postMessage({ type: "mermaidPngSaveResult", result });
      return;
    }
    if (message.type === "saveMermaidSvg") {
      if (document.uri.scheme !== "file" || typeof message.svg !== "string"
        || message.svg.length === 0 || message.svg.length > 10_000_000
        || !/^<svg(?:\s|>)/i.test(message.svg.trim())) {
        await state.panel.webview.postMessage({
          type: "mermaidSvgSaveResult",
          saved: false,
          detail: "The current document cannot export this Mermaid SVG.",
        });
        return;
      }
      const documentExtension = extname(document.uri.fsPath);
      const documentBaseName = basename(document.uri.fsPath, documentExtension) || "document";
      const diagramNumber = Number.isInteger(message.blockIndex) ? message.blockIndex! + 1 : 1;
      const defaultUri = vscode.Uri.file(resolve(dirname(document.uri.fsPath), `${documentBaseName}-diagram-${diagramNumber}.svg`));
      try {
        const targetUri = await vscode.window.showSaveDialog({
          defaultUri,
          filters: { "SVG image": ["svg"] },
          saveLabel: "Save Mermaid SVG",
        });
        if (!targetUri) {
          await state.panel.webview.postMessage({ type: "mermaidSvgSaveResult", cancelled: true });
          return;
        }
        await vscode.workspace.fs.writeFile(targetUri, Buffer.from(message.svg, "utf8"));
        await state.panel.webview.postMessage({ type: "mermaidSvgSaveResult", saved: true });
      } catch (error) {
        const detail = error instanceof Error ? error.message : "Could not save the Mermaid SVG.";
        await state.panel.webview.postMessage({ type: "mermaidSvgSaveResult", saved: false, detail });
      }
      return;
    }
    if (message.type === "pasteImage") {
      const extension = supportedImageExtension(message.mimeType ?? "");
      if (document.uri.scheme !== "file" || !Array.isArray(message.bytes) || !extension
        || message.bytes.length === 0
        || message.bytes.length > 20_000_000
        || message.bytes.some((byte) => !Number.isInteger(byte) || byte < 0 || byte > 255)
        || !matchesImageSignature(message.mimeType ?? "", message.bytes)) {
        await state.panel.webview.postMessage({
          type: "imagePasteFailed",
          detail: "The pasted image is invalid, unsupported, or larger than 20 MB.",
        });
        return;
      }
      try {
        const documentDirectory = dirname(document.uri.fsPath);
        const assetsUri = vscode.Uri.file(resolve(documentDirectory, "assets"));
        const stamp = new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14);
        const fileName = `img-${stamp}-${randomBytes(3).toString("hex")}.${extension}`;
        const targetUri = vscode.Uri.joinPath(assetsUri, fileName);
        await vscode.workspace.fs.createDirectory(assetsUri);
        await vscode.workspace.fs.writeFile(targetUri, new Uint8Array(message.bytes));
        const relativePath = `./assets/${fileName}`;
        await state.panel.webview.postMessage({
          type: "imageSaved",
          blockIndex: message.blockIndex,
          relativePath,
          webviewUri: state.panel.webview.asWebviewUri(targetUri).toString(),
          canConvertMermaid: await this.canConvertImage(),
        });
      } catch (error) {
        await state.panel.webview.postMessage({
          type: "imagePasteFailed",
          detail: error instanceof Error ? error.message : "Could not save the pasted image.",
        });
      }
      return;
    }
    if (message.type === "convertImageToMermaid") {
      if (document.uri.scheme !== "file" || !message.relativePath) return;
      try {
        const mermaidCode = await this.convertImageToMermaid(document, message.relativePath, message.mimeType ?? "image/png");
        await state.panel.webview.postMessage({
          type: "mermaidConverted",
          blockIndex: message.blockIndex,
          mermaidCode,
        });
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        await state.panel.webview.postMessage({ type: "mermaidConvertFailed", blockIndex: message.blockIndex, detail });
      }
      return;
    }
    if (message.type === "openExternalLink") {
      if (!message.relativePath || !/^https?:\/\//i.test(message.relativePath)) return;
      await vscode.env.openExternal(vscode.Uri.parse(message.relativePath));
      return;
    }
    if (message.type === "peekCode") {
      if (document.uri.scheme !== "file" || typeof message.relativePath !== "string") return;
      const reference = parseLocalCodeReference(message.relativePath);
      if (!reference) return;
      const workspaceRoot = vscode.workspace.getWorkspaceFolder(document.uri)?.uri.fsPath ?? dirname(document.uri.fsPath);
      const targetPath = resolve(dirname(document.uri.fsPath), reference.relativePath);
      const targetRelative = relative(workspaceRoot, targetPath);
      if (isAbsolute(targetRelative) || targetRelative === ".." || targetRelative.startsWith(`..${sep}`)) return;
      try {
        const targetDocument = await vscode.workspace.openTextDocument(vscode.Uri.file(targetPath));
        const startLine = Math.min(Math.max(reference.startLine, 1), targetDocument.lineCount);
        const endLine = Math.min(Math.max(reference.endLine ?? startLine + 20, startLine), targetDocument.lineCount);
        const code = Array.from({ length: endLine - startLine + 1 }, (_, offset) =>
          targetDocument.lineAt(startLine + offset - 1).text).join("\n");
        await state.panel.webview.postMessage({
          type: "codePeekResult",
          blockIndex: message.blockIndex,
          filePath: reference.relativePath,
          startLine,
          endLine,
          code,
          diagnosticCount: vscode.languages.getDiagnostics(vscode.Uri.file(targetPath)).length,
        });
      } catch {
        await state.panel.webview.postMessage({ type: "codePeekFailed", blockIndex: message.blockIndex });
      }
      return;
    }
    if (message.type === "resolveImage") {
      if (document.uri.scheme !== "file" || !message.relativePath) return;
      const documentDirectory = dirname(document.uri.fsPath);
      const targetPath = resolve(documentDirectory, message.relativePath);
      const relativePath = relative(documentDirectory, targetPath);
      if (isAbsolute(relativePath) || relativePath === ".." || relativePath.startsWith(`..${sep}`)) return;
      try {
        await vscode.workspace.fs.stat(vscode.Uri.file(targetPath));
        await state.panel.webview.postMessage({
          type: "imageResolved",
          relativePath: message.relativePath,
          webviewUri: state.panel.webview.asWebviewUri(vscode.Uri.file(targetPath)).toString(),
        });
      } catch {
        return;
      }
      return;
    }
    if (message.type === "switchSessionDiffMode") {
      if (message.mode !== "unsaved" && message.mode !== "session") return;
      state.sessionDiffMode = message.mode;
      await this.sendSessionDiff(document, state);
      return;
    }
    if (message.type === "resetSessionBaseline") {
      state.sessionBaselineMarkdown = document.getText();
      state.latestSessionDiffs = [];
      await this.sendSessionDiff(document, state);
      return;
    }
    if (message.type === "revertSessionBlock") {
      if (message.revision !== document.version || !Number.isInteger(message.blockIndex)) return;
      await this.revertSessionBlock(document, state, message.blockIndex!);
      return;
    }
    if (message.type === "revertGitBlock") {
      if (message.revision !== document.version || !Number.isInteger(message.blockIndex)) return;
      const hunks = await this.gitHunks(document);
      const blocks = this.getBlocks(document, state);
      const block = blocks[message.blockIndex ?? -1];
      if (!block) return;
      const matched = hunks.filter((hunk) => hunkOverlapsBlock(hunk, block));
      if (matched.length === 0) return;
      const edit = new vscode.WorkspaceEdit();
      for (const hunk of matched.sort((left, right) => right.startLine - left.startLine)) {
        const start = new vscode.Position(Math.max(0, hunk.startLine), 0);
        const end = hunk.endLine >= hunk.startLine && hunk.endLine < document.lineCount
          ? document.lineAt(hunk.endLine).rangeIncludingLineBreak.end
          : start;
        const replacement = hunk.originalText.length > 0 ? `${hunk.originalText}\n` : "";
        edit.replace(document.uri, new vscode.Range(start, end), replacement);
      }
      state.applying = true;
      try {
        if (!await vscode.workspace.applyEdit(edit)) throw new Error("VS Code rejected the block revert.");
        await this.sendDocument(document, state, "gitReverted");
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        await state.panel.webview.postMessage({ type: "updateError", detail });
      } finally {
        state.applying = false;
      }
      return;
    }
    if (message.type === "saveZoom") {
      const zoom = normalizeZoom(message.zoom ?? Number.NaN);
      if (zoom !== undefined) await this.context.workspaceState.update(FastmdEditorProvider.zoomStateKey, zoom);
      return;
    }
    if (message.type === "saveTableLayout") {
      if (!Number.isInteger(message.tableIndex) || !Number.isInteger(message.columnCount) || !message.layout) return;
      const key = this.tableStateKey(document);
      const layouts = this.context.workspaceState.get<Record<string, TableLayoutState>>(key, {});
      layouts[String(message.tableIndex)] = normalizeTableLayout(message.layout, message.columnCount!);
      await this.context.workspaceState.update(key, layouts);
      return;
    }
    if (message.type === "ready") {
      try {
        this.core ??= await this.corePromise;
        await this.sendDocument(document, state, "initialize");
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        await state.panel.webview.postMessage({ type: "coreError", detail });
      }
      return;
    }
    if (message.type === "rendered") {
      state.rendered = true;
      state.renderMilliseconds = message.renderMilliseconds ?? 0;
      const metrics = {
        parseMilliseconds: state.parseMilliseconds,
        renderMilliseconds: state.renderMilliseconds,
      };
      for (const resolve of state.renderedWaiters) resolve(metrics);
      state.renderedWaiters.clear();
      return;
    }
    if (message.type === "undo" || message.type === "redo") {
      await vscode.commands.executeCommand(message.type);
      return;
    }
    if (message.type !== "update" || (!Array.isArray(message.blocks) && !Array.isArray(message.blockPatches))) return;
    if (state.applying) {
      await state.panel.webview.postMessage({
        type: "revisionRejected",
        revision: document.version,
        editGeneration: message.editGeneration,
        deferred: true,
      });
      return;
    }
    if (message.revision !== document.version || !this.core) {
      await state.panel.webview.postMessage({
        type: "revisionRejected",
        revision: document.version,
        editGeneration: message.editGeneration,
      });
      return;
    }

    state.applying = true;
    try {
      let nextBlocks = message.blocks;
      if (!nextBlocks && message.blockPatches) {
        nextBlocks = structuredClone(state.lastBlocks);
        for (const patch of message.blockPatches) {
          if (!Number.isInteger(patch.index) || patch.index < 0 || patch.index >= nextBlocks.length || !patch.block) {
            throw new Error("Fastmd received an invalid block patch.");
          }
          nextBlocks[patch.index] = patch.block;
        }
      }
      if (!nextBlocks) throw new Error("Fastmd received an empty update.");
      const before = document.getText();
      const markdown = this.core.blocksToMarkdown(nextBlocks);
      const replacement = minimalTextReplacement(before, markdown);
      if (replacement) {
        const edit = new vscode.WorkspaceEdit();
        edit.replace(
          document.uri,
          new vscode.Range(document.positionAt(replacement.startOffset), document.positionAt(replacement.endOffset)),
          replacement.text,
        );
        if (!await vscode.workspace.applyEdit(edit)) {
          throw new Error("VS Code rejected the document update.");
        }
      }
      state.revision = document.version;
      const key = document.uri.toString();
      this.blockCache.delete(key);
      state.lastBlocks = this.getBlocks(document, state);
      await state.panel.webview.postMessage({
        type: "applied",
        revision: document.version,
        editGeneration: message.editGeneration,
        blocks: message.blockPatches ? undefined : state.lastBlocks,
        patched: Boolean(message.blockPatches),
        gitHunks: await this.gitHunks(document),
      });
      this.scheduleSessionDiff(document, state);
      for (const resolve of state.benchmarkWaiters) resolve();
      state.benchmarkWaiters.clear();
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      await state.panel.webview.postMessage({ type: "updateError", detail });
    } finally {
      state.applying = false;
    }
  }

  private async createInitialState(document: vscode.TextDocument, state: FastmdState): Promise<FastmdInitialState> {
    this.core ??= await this.corePromise;
    const blocks = this.getBlocks(document, state);
    const savedZoom = this.context.workspaceState.get<number>(FastmdEditorProvider.zoomStateKey, 1);
    const tableLayouts = this.context.workspaceState.get<Record<string, TableLayoutState>>(this.tableStateKey(document), {});
    if (document.uri.scheme === "file") {
      try {
        const bytes = await vscode.workspace.fs.readFile(document.uri);
        state.lastSavedMarkdown = Buffer.from(bytes).toString("utf8");
      } catch {
        state.lastSavedMarkdown = document.getText();
      }
    }
    state.lastBlocks = blocks;
    const sessionDiffs = this.computeSessionDiff(document, state);
    state.latestSessionDiffs = sessionDiffs;
    return {
      revision: document.version,
      blocks,
      zoom: normalizeZoom(savedZoom) ?? 1,
      tableLayouts,
      gitHunks: await this.gitHunks(document),
      sessionDiffs,
      sessionDiffMode: state.sessionDiffMode,
      hasAutoSave: this.hasAutoSave(),
    };
  }

  private async refreshDocumentFromDisk(
    document: vscode.TextDocument,
    state: FastmdState,
    type: "documentChanged" | "documentReloaded",
    force = false,
  ): Promise<void> {
    if (document.uri.scheme !== "file" || state.applying) return;
    try {
      const bytes = await vscode.workspace.fs.readFile(document.uri);
      const diskText = Buffer.from(bytes).toString("utf8");
      if (!force && diskText === document.getText()) return;
      this.core ??= await this.corePromise;
      const blocks = this.core.markdownToBlocks(diskText);
      const preserveConflict = document.isDirty;
      const externalChanges = externalBlockChanges(state.lastBlocks, blocks);
      if (!preserveConflict) state.lastBlocks = blocks;
      await state.panel.webview.postMessage({
        type,
        revision: document.version,
        blocks,
        externalChanges,
        preserveConflict,
        gitHunks: await this.gitHunks(document),
        zoom: normalizeZoom(this.context.workspaceState.get<number>(FastmdEditorProvider.zoomStateKey, 1)) ?? 1,
        tableLayouts: this.context.workspaceState.get<Record<string, TableLayoutState>>(this.tableStateKey(document), {}),
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      await state.panel.webview.postMessage({ type: "updateError", detail });
    }
  }

  private async openLocalLink(document: vscode.TextDocument, rawPath: string): Promise<void> {
    if (document.uri.scheme !== "file") return;
    const withoutFragment = rawPath.trim().split("#", 1)[0];
    const pathOnly = withoutFragment.split("?", 1)[0];
    if (!pathOnly) return;
    if (/^[a-z][a-z0-9+.-]*:/i.test(pathOnly) && !/^file:/i.test(pathOnly)) return;
    let decodedPath = pathOnly;
    try {
      decodedPath = decodeURIComponent(pathOnly.replace(/^<|>$/g, ""));
    } catch {
      return;
    }
    let targetUri: vscode.Uri;
    if (/^file:/i.test(decodedPath)) {
      targetUri = vscode.Uri.parse(decodedPath);
    } else {
      targetUri = vscode.Uri.file(isAbsolute(decodedPath)
        ? decodedPath
        : resolve(dirname(document.uri.fsPath), decodedPath));
    }
    try {
      const stat = await vscode.workspace.fs.stat(targetUri);
      if ((stat.type & vscode.FileType.Directory) !== 0) return;
      if ([".md", ".markdown"].includes(extname(targetUri.fsPath).toLowerCase())) {
        await vscode.commands.executeCommand("vscode.openWith", targetUri, "fastmd.editor");
        return;
      }
      const lineMatch = rawPath.match(/#L(\d+)(?:-L(\d+))?$/i);
      const targetDocument = await vscode.workspace.openTextDocument(targetUri);
      const startLine = lineMatch ? Math.max(1, Math.min(Number(lineMatch[1]), targetDocument.lineCount)) - 1 : 0;
      const endLine = lineMatch?.[2]
        ? Math.max(startLine, Math.min(Number(lineMatch[2]), targetDocument.lineCount) - 1)
        : startLine;
      await vscode.window.showTextDocument(targetDocument, {
        preview: true,
        selection: lineMatch ? new vscode.Range(startLine, 0, endLine, 0) : undefined,
      });
    } catch {
      return;
    }
  }

  private getBlocks(document: vscode.TextDocument, state: FastmdState): FastmdBlock[] {
    if (!this.core) return [];
    const key = document.uri.toString();
    const cached = this.blockCache.get(key);
    if (cached?.version === document.version) return cached.blocks;
    const started = performance.now();
    const blocks = this.core.markdownToBlocks(document.getText());
    state.parseMilliseconds = performance.now() - started;
    this.blockCache.delete(key);
    this.blockCache.set(key, { version: document.version, blocks });
    if (this.blockCache.size > 20) this.blockCache.delete(this.blockCache.keys().next().value as string);
    return blocks;
  }

  private async canConvertImage(): Promise<boolean> {
    const runtime = vscode as unknown as { lm?: LanguageModelRuntime; LanguageModelChatMessage?: { User(parts: unknown[]): unknown }; LanguageModelTextPart?: new (text: string) => unknown; LanguageModelDataPart?: { image(data: Uint8Array, mime: string): unknown } };
    if (!runtime.lm || !runtime.LanguageModelChatMessage || !runtime.LanguageModelTextPart || !runtime.LanguageModelDataPart) return false;
    try {
      return (await runtime.lm.selectChatModels()).length > 0;
    } catch {
      return false;
    }
  }

  private async convertImageToMermaid(document: vscode.TextDocument, relativePath: string, expectedMime: string): Promise<string> {
    const runtime = vscode as unknown as { lm?: LanguageModelRuntime; LanguageModelChatMessage?: { User(parts: unknown[]): unknown }; LanguageModelTextPart?: new (text: string) => unknown; LanguageModelDataPart?: { image(data: Uint8Array, mime: string): unknown } };
    if (!runtime.lm || !runtime.LanguageModelChatMessage || !runtime.LanguageModelTextPart || !runtime.LanguageModelDataPart) {
      throw new Error("Multimodal language models are not available in this VS Code environment.");
    }
    const models = await runtime.lm.selectChatModels();
    const model = models.find((candidate) => /gpt-4o|claude|sonnet|gemini/i.test(`${candidate.id ?? ""} ${candidate.family ?? ""}`)) ?? models[0];
    if (!model) throw new Error("No language model is available.");
    const documentDirectory = dirname(document.uri.fsPath);
    const targetPath = resolve(documentDirectory, relativePath);
    const targetRelative = relative(documentDirectory, targetPath);
    if (isAbsolute(targetRelative) || targetRelative === ".." || targetRelative.startsWith(`..${sep}`)) {
      throw new Error("The image path is outside the Markdown directory.");
    }
    const bytes = await vscode.workspace.fs.readFile(vscode.Uri.file(targetPath));
    const extensionMime: Record<string, string> = {
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".webp": "image/webp",
      ".gif": "image/gif",
      ".png": "image/png",
    };
    const mimeType = extensionMime[extname(targetPath).toLowerCase()] ?? expectedMime;
    if (!matchesImageSignature(mimeType, Array.from(bytes.slice(0, 12)))) {
      throw new Error("The image content does not match its file type.");
    }
    const prompt = [
      "Convert this diagram image into valid Mermaid source.",
      "Output only Mermaid code without code fences or explanation.",
      "Preserve labels and connections; quote labels that contain spaces or non-ASCII characters.",
    ].join("\n");
    const message = runtime.LanguageModelChatMessage.User([
      runtime.LanguageModelDataPart.image(bytes, mimeType),
      new runtime.LanguageModelTextPart(prompt),
    ]);
    const tokenSource = new vscode.CancellationTokenSource();
    try {
      const response = await model.sendRequest([message], {}, tokenSource.token);
      let output = "";
      for await (const chunk of response.text) output += chunk;
      const mermaid = sanitizeMermaidOutput(output);
      if (!mermaid) throw new Error("The language model returned empty Mermaid source.");
      return mermaid;
    } finally {
      tokenSource.dispose();
    }
  }

  private computeSessionDiff(document: vscode.TextDocument, state: FastmdState): SessionBlockDiff[] {
    if (!this.core) return [];
    const baseline = state.sessionDiffMode === "session"
      ? state.sessionBaselineMarkdown
      : state.lastSavedMarkdown;
    return this.core.sessionDiffs(baseline, document.getText());
  }

  private scheduleSessionDiff(document: vscode.TextDocument, state: FastmdState): void {
    if (state.sessionDiffTimer) clearTimeout(state.sessionDiffTimer);
    state.sessionDiffTimer = setTimeout(() => {
      state.sessionDiffTimer = undefined;
      void this.sendSessionDiff(document, state);
    }, 150);
  }

  private async sendSessionDiff(document: vscode.TextDocument, state: FastmdState): Promise<void> {
    const diffs = this.computeSessionDiff(document, state);
    state.latestSessionDiffs = diffs;
    await state.panel.webview.postMessage({
      type: "sessionDiffUpdated",
      revision: document.version,
      mode: state.sessionDiffMode,
      blocks: this.getBlocks(document, state),
      diffs,
      hasAutoSave: this.hasAutoSave(),
    });
  }

  private async revertSessionBlock(
    document: vscode.TextDocument,
    state: FastmdState,
    blockIndex: number,
  ): Promise<void> {
    const target = state.latestSessionDiffs.find((diff) => diff.blockIndex === blockIndex);
    if (!target || !this.core) return;

    if (target.status === "moved" && target.baselineBlockIndex !== null) {
      const currentBlocks = this.core.markdownToBlocks(document.getText());
      const movedIndex = currentBlocks.findIndex((block) => block.startLine === target.startLine);
      if (movedIndex < 0) return;
      const lines = document.getText().replace(/\r\n/g, "\n").split("\n");
      const removalEnd = target.endLine < lines.length && lines[target.endLine]?.trim() === ""
        ? target.endLine + 1
        : target.endLine;
      lines.splice(target.startLine, removalEnd - target.startLine);
      const blocksAfterRemoval = currentBlocks.filter((_, index) => index !== movedIndex);
      const insertionIndex = Math.min(target.baselineBlockIndex, blocksAfterRemoval.length);
      const nextBlock = blocksAfterRemoval[insertionIndex];
      const removedLineCount = removalEnd - target.startLine;
      const insertionLine = nextBlock?.startLine === undefined
        ? lines.length
        : nextBlock.startLine > target.startLine
          ? nextBlock.startLine - removedLineCount
          : nextBlock.startLine;
      const insertion = target.beforeMarkdown.split("\n");
      if (insertionLine > 0 && lines[insertionLine - 1]?.trim() !== "") insertion.unshift("");
      if (insertionLine < lines.length && lines[insertionLine]?.trim() !== "") insertion.push("");
      lines.splice(insertionLine, 0, ...insertion);
      const edit = new vscode.WorkspaceEdit();
      const end = document.lineAt(document.lineCount - 1).rangeIncludingLineBreak.end;
      const lineEnding = document.eol === vscode.EndOfLine.CRLF ? "\r\n" : "\n";
      const replacement = `${lines.join("\n").replace(/\n+$/, "")}\n`.replace(/\n/g, lineEnding);
      edit.replace(document.uri, new vscode.Range(new vscode.Position(0, 0), end), replacement);
      state.applying = true;
      try {
        if (!await vscode.workspace.applyEdit(edit)) throw new Error("VS Code rejected the block restore.");
        state.lastBlocks = this.getBlocks(document, state);
        await this.sendDocument(document, state, "documentChanged");
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        await state.panel.webview.postMessage({ type: "updateError", detail });
      } finally {
        state.applying = false;
      }
      this.scheduleSessionDiff(document, state);
      return;
    }

    const edit = new vscode.WorkspaceEdit();
    if (target.status === "added") {
      const endLine = target.endLine < document.lineCount && document.lineAt(target.endLine).isEmptyOrWhitespace
        ? target.endLine + 1
        : target.endLine;
      const end = endLine < document.lineCount
        ? new vscode.Position(endLine, 0)
        : document.lineAt(document.lineCount - 1).rangeIncludingLineBreak.end;
      edit.delete(document.uri, new vscode.Range(
        new vscode.Position(target.startLine, 0),
        end,
      ));
    } else {
      const end = target.endLine < document.lineCount
        ? new vscode.Position(target.endLine, 0)
        : document.lineAt(document.lineCount - 1).rangeIncludingLineBreak.end;
      edit.replace(
        document.uri,
        new vscode.Range(new vscode.Position(target.startLine, 0), end),
        target.endLine < document.lineCount ? `${target.beforeMarkdown}\n` : target.beforeMarkdown,
      );
    }

    state.applying = true;
    try {
      if (!await vscode.workspace.applyEdit(edit)) throw new Error("VS Code rejected the block restore.");
      state.lastBlocks = this.getBlocks(document, state);
      await this.sendDocument(document, state, "documentChanged");
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      await state.panel.webview.postMessage({ type: "updateError", detail });
    } finally {
      state.applying = false;
    }
    this.scheduleSessionDiff(document, state);
  }

  private hasAutoSave(): boolean {
    const autoSave = vscode.workspace.getConfiguration("files").get<string>("autoSave", "off");
    return autoSave !== "off";
  }

  private async gitHunks(document: vscode.TextDocument): Promise<LineHunk[]> {
    const extension = vscode.extensions.getExtension("vscode.git");
    if (!extension) return [];
    try {
      const apiContainer = extension.isActive ? extension.exports : await extension.activate();
      const api = (apiContainer.getAPI?.(1) as GitApi | undefined);
      const repository = api?.getRepository(document.uri);
      if (!repository) return [];
      const repositoryPath = relative(repository.rootUri.fsPath, document.uri.fsPath).replaceAll("\\", "/");
      const headText = await repository.show("HEAD", repositoryPath);
      return computeLineHunks(headText, document.getText());
    } catch {
      return [];
    }
  }

  private async sendDocument(
    document: vscode.TextDocument,
    state: FastmdState,
    type: string,
    preserveConflict = false,
  ): Promise<void> {
    if (!this.core) return;
    state.revision = document.version;
    const blocks = this.getBlocks(document, state);
    const externalChanges: ExternalBlockChange[] = type === "documentChanged" || type === "documentReloaded"
      ? externalBlockChanges(state.lastBlocks, blocks)
      : [];
    state.lastBlocks = blocks;
    await state.panel.webview.postMessage({
      type,
      revision: document.version,
      blocks,
      externalChanges,
      preserveConflict,
      gitHunks: await this.gitHunks(document),
      zoom: normalizeZoom(this.context.workspaceState.get<number>(FastmdEditorProvider.zoomStateKey, 1)) ?? 1,
      tableLayouts: this.context.workspaceState.get<Record<string, TableLayoutState>>(this.tableStateKey(document), {}),
    });
  }

  waitUntilRendered(resource: vscode.Uri): Promise<FastmdRenderMetrics> {
    const state = this.states.get(resource.toString());
    if (!state) return Promise.reject(new Error("Fastmd editor state was not created."));
    if (state.rendered) {
      return Promise.resolve({
        parseMilliseconds: state.parseMilliseconds,
        renderMilliseconds: state.renderMilliseconds,
      });
    }
    return new Promise((resolve) => state.renderedWaiters.add(resolve));
  }

  async benchmarkEdit(resource: vscode.Uri, blockIndex: number, text: string): Promise<void> {
    const state = this.states.get(resource.toString());
    if (!state) throw new Error("Fastmd editor state was not created.");
    let resolveApplied: () => void = () => undefined;
    const applied = new Promise<void>((resolve) => {
      resolveApplied = resolve;
      state.benchmarkWaiters.add(resolve);
    });
    let timeout: NodeJS.Timeout | undefined;
    const timedOut = new Promise<never>((_, reject) => {
      timeout = setTimeout(() => reject(new Error("Fastmd benchmark edit timed out.")), 15000);
    });
    try {
      if (!await state.panel.webview.postMessage({ type: "benchmarkEdit", blockIndex, text })) {
        throw new Error("Fastmd benchmark edit was not delivered to the Webview.");
      }
      await Promise.race([applied, timedOut]);
    } finally {
      if (timeout) clearTimeout(timeout);
      state.benchmarkWaiters.delete(resolveApplied);
    }
  }

  private renderHtml(webview: vscode.Webview, initialState?: FastmdInitialState, error?: string): string {
    const nonce = randomBytes(16).toString("hex");
    const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, "dist", "webview.js"));
    const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, "dist", "webview.css"));
    const encodedInitialState = initialState ? JSON.stringify(initialState).replaceAll("<", "\\u003c") : "null";
    const encodedError = JSON.stringify(error ?? "").replaceAll("<", "\\u003c");
    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; img-src ${webview.cspSource} data:; script-src 'nonce-${nonce}';">
  <link rel="stylesheet" href="${styleUri}">
  <title>Fastmd</title>
</head>
<body>
  <div id="app" aria-live="polite">Loading Fastmd...</div>
  <script nonce="${nonce}">globalThis.__FASTMD_INITIAL_STATE__ = ${encodedInitialState}; globalThis.__FASTMD_INITIAL_ERROR__ = ${encodedError};</script>
  <script type="module" nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }
}

export function activate(context: vscode.ExtensionContext): void {
  const provider = new FastmdEditorProvider(context);
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(provider.viewType, provider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.commands.registerCommand("fastmd.open", async (resource?: vscode.Uri) => {
      const target = resource ?? vscode.window.activeTextEditor?.document.uri;
      if (!target) return;
      await vscode.commands.executeCommand("vscode.openWith", target, provider.viewType);
    }),
    vscode.commands.registerCommand("fastmd.openSource", async (resource?: vscode.Uri) => {
      const target = resource ?? vscode.window.activeTextEditor?.document.uri;
      if (!target) return;
      await vscode.commands.executeCommand("vscode.openWith", target, "default");
    }),
    vscode.commands.registerCommand("fastmd.waitUntilRendered", (resource: vscode.Uri) => provider.waitUntilRendered(resource)),
    vscode.commands.registerCommand("fastmd.benchmarkEdit", (resource: vscode.Uri, blockIndex: number, text: string) =>
      provider.benchmarkEdit(resource, blockIndex, text)),
  );
}

export function deactivate(): void {}
