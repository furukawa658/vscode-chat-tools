import * as vscode from "vscode";
import { randomBytes } from "node:crypto";
import { FastmdBlock, FastmdCore } from "./wasm";

interface FastmdState {
  revision: number;
  applying: boolean;
  panel: vscode.WebviewPanel;
}

class FastmdEditorProvider implements vscode.CustomTextEditorProvider {
  readonly viewType = "fastmd.editor";
  private core: FastmdCore | undefined;
  private corePromise: Promise<FastmdCore>;
  private readonly states = new Map<string, FastmdState>();

  constructor(private readonly context: vscode.ExtensionContext) {
    this.corePromise = FastmdCore.load(context.extensionUri.fsPath);
  }

  async resolveCustomTextEditor(document: vscode.TextDocument, webviewPanel: vscode.WebviewPanel): Promise<void> {
    const webview = webviewPanel.webview;
    webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, "dist")],
    };
    const key = document.uri.toString();
    const state: FastmdState = { revision: document.version, applying: false, panel: webviewPanel };
    this.states.set(key, state);
    webviewPanel.onDidDispose(() => {
      if (this.states.get(key) === state) this.states.delete(key);
    });

    webview.html = this.renderHtml(webview);
    const disposables: vscode.Disposable[] = [];
    disposables.push(webview.onDidReceiveMessage(async (message: unknown) => this.handleMessage(document, state, message)));
    const documentChange = vscode.workspace.onDidChangeTextDocument((event) => {
      if (event.document !== document || state.applying) return;
      this.sendDocument(document, state, "documentChanged");
    });
    disposables.push(documentChange);
    webviewPanel.onDidDispose(() => vscode.Disposable.from(...disposables).dispose());

    try {
      this.core = await this.corePromise;
      await webview.postMessage({ type: "coreReady" });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      await webview.postMessage({ type: "coreError", detail });
    }
  }

  private async handleMessage(document: vscode.TextDocument, state: FastmdState, raw: unknown): Promise<void> {
    if (!raw || typeof raw !== "object") return;
    const message = raw as { type?: string; blocks?: FastmdBlock[]; revision?: number };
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
    if (message.type === "undo" || message.type === "redo") {
      await vscode.commands.executeCommand(message.type);
      return;
    }
    if (message.type !== "update" || !Array.isArray(message.blocks)) return;
    if (message.revision !== document.version || !this.core || state.applying) {
      await state.panel.webview.postMessage({ type: "revisionRejected", revision: document.version });
      return;
    }

    state.applying = true;
    try {
      const markdown = this.core.blocksToMarkdown(message.blocks);
      if (markdown !== document.getText()) {
        const edit = new vscode.WorkspaceEdit();
        const end = document.lineCount === 0
          ? new vscode.Position(0, 0)
          : document.lineAt(document.lineCount - 1).rangeIncludingLineBreak.end;
        edit.replace(document.uri, new vscode.Range(new vscode.Position(0, 0), end), markdown);
        if (!await vscode.workspace.applyEdit(edit)) {
          throw new Error("VS Code rejected the document update.");
        }
      }
      state.revision = document.version;
      await state.panel.webview.postMessage({ type: "applied", revision: document.version });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      await state.panel.webview.postMessage({ type: "updateError", detail });
    } finally {
      state.applying = false;
    }
  }

  private async sendDocument(document: vscode.TextDocument, state: FastmdState, type: string): Promise<void> {
    if (!this.core) return;
    state.revision = document.version;
    await state.panel.webview.postMessage({
      type,
      revision: document.version,
      blocks: this.core.markdownToBlocks(document.getText()),
    });
  }

  private renderHtml(webview: vscode.Webview): string {
    const nonce = randomBytes(16).toString("hex");
    const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, "dist", "webview.js"));
    const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, "dist", "webview.css"));
    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; img-src ${webview.cspSource} data:; script-src 'nonce-${nonce}';">
  <link rel="stylesheet" href="${styleUri}">
  <title>Fastmd</title>
</head>
<body>
  <div id="app" aria-live="polite">Loading Fastmd...</div>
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
  );
}

export function deactivate(): void {}
