import * as vscode from "vscode";
import { moveStructuralBlock, type MoveDirection, type StructuredLanguage } from "./mover";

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

async function move(direction: MoveDirection): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) return;
  const language = languageFor(editor.document);
  if (!language) return;

  const source = editor.document.getText();
  const offset = editor.document.offsetAt(editor.selection.active);
  const result = moveStructuralBlock(source, offset, direction, language);
  if (!result.changed) {
    if (result.reason === "Cursor is not inside a movable YAML block" || result.reason === "Cursor is not inside a movable JSON block") {
      await vscode.commands.executeCommand(direction === "up" ? "editor.action.moveLinesUpAction" : "editor.action.moveLinesDownAction");
      return;
    }
    if (result.reason) void vscode.window.showWarningMessage(`Block Move: ${result.reason}`);
    return;
  }

  const minimal = computeMinimalEdit(editor.document, source, result.text);
  if (!minimal) return;
  const edit = new vscode.WorkspaceEdit();
  edit.replace(editor.document.uri, minimal.range, minimal.replacement);
  const applied = await vscode.workspace.applyEdit(edit);
  if (!applied) {
    void vscode.window.showErrorMessage("Block Move could not apply the structural move.");
    return;
  }
  if (result.cursorOffset !== undefined) {
    const position = editor.document.positionAt(Math.min(result.cursorOffset, editor.document.getText().length));
    editor.selection = new vscode.Selection(position, position);
  }
}

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.commands.registerCommand("block-move.moveUp", () => move("up")),
    vscode.commands.registerCommand("block-move.moveDown", () => move("down")),
  );
}

export function deactivate(): void {
  // VS Code disposes all registered resources.
}
