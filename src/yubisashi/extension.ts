import * as vscode from "vscode";
import { BoundaryPoint, boundaryMarkdown, extractBoundaryPoints } from "./extractor";

interface CachedBoundaries {
  version: number;
  points: BoundaryPoint[];
}

function rangeFor(document: vscode.TextDocument, point: BoundaryPoint): vscode.Range | undefined {
  const documentLength = document.getText().length;
  if (point.start < 0 || point.end < point.start || point.end > documentLength) return undefined;
  return new vscode.Range(document.positionAt(point.start), document.positionAt(point.end));
}

function vitestSnippet(point: BoundaryPoint): string {
  const title = point.expression.replaceAll("'", "\\'");
  const cases = point.candidates.map((candidate) => `  [${candidate.value}, ${candidate.valid}],`).join("\n");
  return [
    `describe('${title}', () => {`,
    `  it.each([`,
    cases,
    `  ])('handles boundary value %s', (value, expectedValid) => {`,
    `    // TODO: call the function or schema under test with value`,
    `    // expect(result).toBe(expectedValid);`,
    `  });`,
    `});`,
    "",
  ].join("\n");
}

function boundaryDiagnostic(document: vscode.TextDocument, point: BoundaryPoint): vscode.Diagnostic | undefined {
  const range = rangeFor(document, point);
  if (!range) return undefined;
  const values = point.candidates.map((candidate) => candidate.value).join(", ");
  const diagnostic = new vscode.Diagnostic(
    range,
    `Boundary candidates: ${values}`,
    vscode.DiagnosticSeverity.Information,
  );
  diagnostic.code = "yubisashi-boundary";
  diagnostic.source = "Yubisashi";
  diagnostic.relatedInformation = point.candidates.map((candidate) => new vscode.DiagnosticRelatedInformation(
    new vscode.Location(document.uri, range),
    `${candidate.value}: ${candidate.valid ? "valid" : "invalid"} (${candidate.reason})`,
  ));
  return diagnostic;
}

class BoundaryCodeActionProvider implements vscode.CodeActionProvider {
  constructor(private readonly cache: Map<string, CachedBoundaries>) {}

  provideCodeActions(document: vscode.TextDocument, _range: vscode.Range, context: vscode.CodeActionContext): vscode.CodeAction[] {
    const cached = this.cache.get(document.uri.toString());
    if (!cached || cached.version !== document.version) return [];
    return context.diagnostics
      .filter((diagnostic) => diagnostic.code === "yubisashi-boundary")
      .map((diagnostic) => {
        const point = cached.points.find((candidate) =>
          rangeFor(document, candidate)?.intersection(diagnostic.range),
        );
        if (!point) return undefined;
        const action = new vscode.CodeAction("Yubisashi: Copy Vitest boundary scaffold", vscode.CodeActionKind.QuickFix);
        action.command = {
          command: "yubisashi.copyBoundaryScaffold",
          title: "Copy Vitest boundary scaffold",
          arguments: [document.uri.toString(), point.start, document.version],
        };
        action.diagnostics = [diagnostic];
        action.isPreferred = false;
        return action;
      })
      .filter((action): action is vscode.CodeAction => action !== undefined);
  }
}

class BoundaryHoverProvider implements vscode.HoverProvider {
  constructor(private readonly cache: Map<string, CachedBoundaries>) {}

  provideHover(document: vscode.TextDocument, position: vscode.Position): vscode.Hover | undefined {
    const cached = this.cache.get(document.uri.toString());
    if (!cached || cached.version !== document.version) return undefined;
    const point = cached.points.find((candidate) =>
      rangeFor(document, candidate)?.contains(position),
    );
    if (!point) return undefined;
    const range = rangeFor(document, point);
    if (!range) return undefined;
    const markdown = new vscode.MarkdownString(boundaryMarkdown(point));
    markdown.isTrusted = false;
    return new vscode.Hover(markdown, range);
  }
}

export function activate(context: vscode.ExtensionContext) {
  const diagnostics = vscode.languages.createDiagnosticCollection("yubisashi");
  const cache = new Map<string, CachedBoundaries>();

  const refresh = (document: vscode.TextDocument) => {
    if (!["typescript", "typescriptreact"].includes(document.languageId)) return;
    const enabled = vscode.workspace.getConfiguration("yubisashi", document.uri).get("enabled", true);
    const points = enabled ? extractBoundaryPoints(document.fileName, document.getText()) : [];
    cache.set(document.uri.toString(), { version: document.version, points });
    diagnostics.set(
      document.uri,
      points
        .map((point) => boundaryDiagnostic(document, point))
        .filter((diagnostic): diagnostic is vscode.Diagnostic => diagnostic !== undefined),
    );
  };

  const clear = (document: vscode.TextDocument) => {
    cache.delete(document.uri.toString());
    diagnostics.delete(document.uri);
  };

  for (const document of vscode.workspace.textDocuments) refresh(document);

  context.subscriptions.push(
    diagnostics,
    vscode.languages.registerHoverProvider(
      [{ language: "typescript" }, { language: "typescriptreact" }],
      new BoundaryHoverProvider(cache),
    ),
    vscode.languages.registerCodeActionsProvider(
      [{ language: "typescript" }, { language: "typescriptreact" }],
      new BoundaryCodeActionProvider(cache),
      { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] },
    ),
    vscode.workspace.onDidOpenTextDocument(refresh),
    vscode.workspace.onDidChangeTextDocument((event) => refresh(event.document)),
    vscode.workspace.onDidCloseTextDocument(clear),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (!event.affectsConfiguration("yubisashi")) return;
      for (const document of vscode.workspace.textDocuments) refresh(document);
    }),
    vscode.commands.registerCommand("yubisashi.scanDocument", () => {
      const document = vscode.window.activeTextEditor?.document;
      if (!document || !["typescript", "typescriptreact"].includes(document.languageId)) {
        void vscode.window.showInformationMessage("Open a TypeScript document to scan boundary values.");
        return;
      }
      refresh(document);
      const count = cache.get(document.uri.toString())?.points.length ?? 0;
      void vscode.window.showInformationMessage(`Yubisashi found ${count} ${count === 1 ? "boundary" : "boundaries"}.`);
    }),
    vscode.commands.registerCommand("yubisashi.copyBoundaryScaffold", async (uri?: string, start?: number, version?: number) => {
      if (!uri || typeof start !== "number" || typeof version !== "number") return;
      const cached = cache.get(uri);
      const document = vscode.workspace.textDocuments.find((item) => item.uri.toString() === uri);
      const point = cached?.points.find((candidate) => candidate.start === start);
      if (!cached || !document || cached.version !== document.version || cached.version !== version || !point) {
        void vscode.window.showInformationMessage("The boundary changed. Run the Quick Fix again after Yubisashi refreshes.");
        return;
      }
      await vscode.env.clipboard.writeText(vitestSnippet(point));
      void vscode.window.showInformationMessage("Yubisashi copied a Vitest boundary scaffold to the clipboard.");
    }),
  );
}

export function deactivate() {}
