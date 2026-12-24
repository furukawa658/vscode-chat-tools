import { basename } from "node:path";
import * as vscode from "vscode";
import {
  buildStructureModel,
  moveStructuralBlock,
  type MoveDirection,
  type StructuredLanguage,
} from "./mover";

const SUPPORTED_LANGUAGES = new Set(["yaml", "json", "jsonc"]);

function languageFor(document: vscode.TextDocument): StructuredLanguage | undefined {
  return SUPPORTED_LANGUAGES.has(document.languageId)
    ? document.languageId as StructuredLanguage
    : undefined;
}

interface MinimalEdit {
  range: vscode.Range;
  replacement: string;
}

function computeMinimalEdit(document: vscode.TextDocument, source: string, next: string): MinimalEdit | undefined {
  if (source === next) return undefined;
  let start = 0;
  const commonLength = Math.min(source.length, next.length);
  while (start < commonLength && source[start] === next[start]) start++;
  let sourceEnd = source.length;
  let nextEnd = next.length;
  while (sourceEnd > start && nextEnd > start && source[sourceEnd - 1] === next[nextEnd - 1]) {
    sourceEnd--;
    nextEnd--;
  }
  return {
    range: new vscode.Range(document.positionAt(start), document.positionAt(sourceEnd)),
    replacement: next.slice(start, nextEnd),
  };
}

async function applyMinimalEdit(document: vscode.TextDocument, source: string, next: string): Promise<boolean> {
  const minimal = computeMinimalEdit(document, source, next);
  if (!minimal) return true;
  const edit = new vscode.WorkspaceEdit();
  edit.replace(document.uri, minimal.range, minimal.replacement);
  return vscode.workspace.applyEdit(edit);
}

async function moveInTextEditor(direction: MoveDirection): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) return;
  const language = languageFor(editor.document);
  if (!language) return;

  const source = editor.document.getText();
  const result = moveStructuralBlock(source, editor.document.offsetAt(editor.selection.active), direction, language);
  if (!result.changed) {
    if (result.reason === "Cursor is not inside a movable YAML block" || result.reason === "Cursor is not inside a movable JSON block") {
      await vscode.commands.executeCommand(direction === "up" ? "editor.action.moveLinesUpAction" : "editor.action.moveLinesDownAction");
      return;
    }
    if (result.reason) void vscode.window.showWarningMessage(`Block Move: ${result.reason}`);
    return;
  }

  if (!await applyMinimalEdit(editor.document, source, result.text)) {
    void vscode.window.showErrorMessage("Block Move could not apply the structural move.");
    return;
  }
  if (result.cursorOffset !== undefined) {
    const position = editor.document.positionAt(Math.min(result.cursorOffset, editor.document.getText().length));
    editor.selection = new vscode.Selection(position, position);
  }
}

interface BlockMoveState {
  panel: vscode.WebviewPanel;
  document: vscode.TextDocument;
  applying: boolean;
  operation: Promise<void>;
}

interface IncomingMessage {
  type?: string;
  revision?: number;
  text?: string;
  offset?: number;
  direction?: MoveDirection;
  itemPath?: string;
}

class BlockMoveEditorProvider implements vscode.CustomTextEditorProvider {
  readonly viewType = "blockMove.editor";
  private readonly states = new Set<BlockMoveState>();

  constructor(private readonly context: vscode.ExtensionContext) {}

  async resolveCustomTextEditor(document: vscode.TextDocument, webviewPanel: vscode.WebviewPanel): Promise<void> {
    const state: BlockMoveState = { panel: webviewPanel, document, applying: false, operation: Promise.resolve() };
    this.states.add(state);
    webviewPanel.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, "dist")],
    };
    webviewPanel.webview.html = this.html(webviewPanel.webview);

    const disposables = [
      webviewPanel.webview.onDidReceiveMessage((message: unknown) => {
        state.operation = state.operation
          .then(() => this.handleMessage(state, message as IncomingMessage))
          .catch(async (error) => {
            await state.panel.webview.postMessage({
              type: "updateError",
              detail: error instanceof Error ? error.message : String(error),
            });
          });
      }),
      vscode.workspace.onDidChangeTextDocument((event) => {
        if (event.document === document && !state.applying) void this.sendDocument(state, undefined, "external");
      }),
    ];
    webviewPanel.onDidDispose(() => {
      this.states.delete(state);
      for (const disposable of disposables) disposable.dispose();
    });
  }

  async open(resource?: vscode.Uri): Promise<void> {
    const target = resource ?? [...this.states].find((state) => state.panel.active)?.document.uri;
    if (target) await vscode.commands.executeCommand("vscode.openWith", target, this.viewType);
  }

  async openSource(resource?: vscode.Uri): Promise<void> {
    const target = resource ?? [...this.states].find((state) => state.panel.active)?.document.uri;
    if (target) await vscode.commands.executeCommand("vscode.openWith", target, "default");
  }

  private html(webview: vscode.Webview): string {
    const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, "dist", "webview.js"));
    const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, "dist", "webview.css"));
    const nonce = Math.random().toString(36).slice(2);
    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
  <link rel="stylesheet" href="${styleUri}">
  <title>Block Move</title>
</head>
<body>
  <div id="app"></div>
  <script nonce="${nonce}" type="module" src="${scriptUri}"></script>
</body>
</html>`;
  }

  private async handleMessage(state: BlockMoveState, message: IncomingMessage): Promise<void> {
    if (message.type === "ready") {
      await this.sendDocument(state);
      return;
    }
    if (message.revision !== state.document.version) {
      await state.panel.webview.postMessage({ type: "stale", revision: state.document.version });
      return;
    }
    const nextText = typeof message.text === "string" ? this.normalizeText(state.document, message.text) : undefined;
    if (message.type === "update" && nextText !== undefined) {
      await this.applyDocumentText(state, nextText);
      return;
    }
    if (message.type === "move") {
      if (
        typeof message.offset !== "number" ||
        (message.direction !== "up" && message.direction !== "down") ||
        (message.itemPath !== undefined && typeof message.itemPath !== "string")
      ) {
        await state.panel.webview.postMessage({ type: "moveError", detail: "Invalid structural move request." });
        return;
      }
      if (nextText !== undefined && !await this.applyDocumentText(state, nextText, false)) return;
      await this.moveBlock(state, message.offset, message.direction, message.itemPath);
      return;
    }
    if (message.type === "save") {
      if (nextText !== undefined && !await this.applyDocumentText(state, nextText, false)) return;
      await state.document.save();
      await this.sendDocument(state, undefined, "saved");
      return;
    }
    if (message.type === "undo") await vscode.commands.executeCommand("undo");
    if (message.type === "redo") await vscode.commands.executeCommand("redo");
    if (message.type === "openSource") {
      if (nextText !== undefined && !await this.applyDocumentText(state, nextText, false)) return;
      await this.openSource(state.document.uri);
    }
  }

  private normalizeText(document: vscode.TextDocument, text: string): string {
    const lineEnding = document.eol === vscode.EndOfLine.CRLF ? "\r\n" : "\n";
    return text.replace(/\r?\n/g, lineEnding);
  }

  private async applyDocumentText(state: BlockMoveState, next: string, notify = true): Promise<boolean> {
    const source = state.document.getText();
    if (source === next) {
      if (notify) await this.sendDocument(state, undefined, "edited");
      return true;
    }
    state.applying = true;
    try {
      if (!await applyMinimalEdit(state.document, source, next)) throw new Error("VS Code rejected the edit.");
      if (notify) await this.sendDocument(state, undefined, "edited");
      return true;
    } catch (error) {
      await state.panel.webview.postMessage({
        type: "updateError",
        detail: error instanceof Error ? error.message : String(error),
      });
      return false;
    } finally {
      state.applying = false;
    }
  }

  private async moveBlock(state: BlockMoveState, offset: number, direction: MoveDirection, itemPath?: string): Promise<void> {
    const language = languageFor(state.document);
    if (!language) return;
    const source = state.document.getText();
    if (itemPath) {
      const selected = buildStructureModel(source, language).items
        .filter((item) => offset >= item.start && offset <= item.end)
        .sort((left, right) => (left.end - left.start) - (right.end - right.start))[0];
      if (selected?.path !== itemPath) {
        await state.panel.webview.postMessage({ type: "moveError", detail: "The selected block changed. Select it again." });
        return;
      }
    }
    const result = moveStructuralBlock(source, offset, direction, language);
    if (!result.changed) {
      await state.panel.webview.postMessage({ type: "moveError", detail: result.reason ?? "This block cannot move." });
      return;
    }
    state.applying = true;
    try {
      if (!await applyMinimalEdit(state.document, source, result.text)) throw new Error("VS Code rejected the structural move.");
      await this.sendDocument(state, result.cursorOffset, "moved");
    } catch (error) {
      await state.panel.webview.postMessage({
        type: "moveError",
        detail: error instanceof Error ? error.message : String(error),
      });
    } finally {
      state.applying = false;
    }
  }

  private async sendDocument(state: BlockMoveState, cursorOffset?: number, reason = "documentChanged"): Promise<void> {
    const language = languageFor(state.document) ?? "json";
    const text = state.document.getText();
    await state.panel.webview.postMessage({
      type: "document",
      reason,
      revision: state.document.version,
      text,
      language,
      structure: buildStructureModel(text, language),
      fileName: basename(state.document.uri.fsPath),
      cursorOffset,
      dirty: state.document.isDirty,
    });
  }
}

export function activate(context: vscode.ExtensionContext): void {
  const provider = new BlockMoveEditorProvider(context);
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(provider.viewType, provider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.commands.registerCommand("block-move.moveUp", () => moveInTextEditor("up")),
    vscode.commands.registerCommand("block-move.moveDown", () => moveInTextEditor("down")),
    vscode.commands.registerCommand("block-move.open", (resource?: vscode.Uri) => provider.open(resource)),
    vscode.commands.registerCommand("block-move.openSource", (resource?: vscode.Uri) => provider.openSource(resource)),
  );
}

export function deactivate(): void {
  // VS Code disposes all registered resources.
}
