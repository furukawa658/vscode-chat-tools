import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { matchesImageSignature, normalizeHtmlTable, parseTsvTable, supportedImageExtension } from "../src/fastmd/clipboard";
import { computeLineHunks, externalBlockChanges, hunkOverlapsBlock } from "../src/fastmd/git-diff";
import { clampMermaidViewerScale, fitMermaidViewerScale } from "../src/fastmd/mermaid-viewer";
import { activeSectionIndexes, autoFitMermaid, sectionHiddenIndexes, sectionRange } from "../src/fastmd/navigation";
import { buildSlideIndexes, minimalTextReplacement, parseLocalCodeReference, sanitizeMermaidOutput } from "../src/fastmd/output";
import { findTextMatches } from "../src/fastmd/search";
import { buildClipboardHtml, resolveActiveSlideIndex } from "../src/fastmd/webview-export";
import { deleteSelectedBlocks, duplicateSelectedBlocks, insertBlocksAfter, moveSelectedBlocks, normalizeBlockSelection, selectBlockRange } from "../src/fastmd/selection";
import { equalColumnWidths, normalizeTableLayout, resizeColumnPair } from "../src/fastmd/table-layout";
import { buildDocumentThemeVariables, buildMermaidThemeVariables, normalizeZoom, parseDocumentSettings, resolveMermaidTheme } from "../src/fastmd/theme";
import { FastmdCore } from "../src/fastmd/wasm";

let corePromise: Promise<FastmdCore> | undefined;

function core(): Promise<FastmdCore> {
  return corePromise ??= FastmdCore.load(resolve("extensions/fastmd"));
}

test("Fastmd uses compact readable defaults for document appearance", () => {
  expect(parseDocumentSettings()).toEqual({
    backgroundColor: "#ffffff",
    foregroundColor: "#1f2328",
    lineHeight: 1.4,
    mermaidThemeVariables: {},
  });
});

test("Fastmd applies document appearance and Mermaid colors from front matter", () => {
  expect(parseDocumentSettings([
    "fastmd:",
    "  background: '#f8fafc'",
    "  foreground: '#172033'",
    "  line-height: 1.25",
    "  zoom: 1.15",
    "mermaid:",
    "  theme: forest",
    "  themeVariables:",
    "    primaryColor: '#fde68a'",
    "    lineColor: '#92400e'",
  ].join("\n"))).toEqual({
    backgroundColor: "#f8fafc",
    foregroundColor: "#172033",
    lineHeight: 1.25,
    zoom: 1.15,
    mermaidTheme: "forest",
    mermaidThemeVariables: {
      primaryColor: "#fde68a",
      lineColor: "#92400e",
    },
  });
});

test("Fastmd ignores unsafe or out-of-range front matter values", () => {
  const settings = parseDocumentSettings([
    "background: 'url(https://example.com/track.png)'",
    "foreground: 'red; display: none'",
    "line-height: 12",
    "zoom: 8",
    "mermaid:",
    "  theme: unknown",
    "  themeVariables:",
    "    primaryColor: 'expression(alert(1))'",
  ].join("\n"));
  expect(settings.backgroundColor).toBe("#ffffff");
  expect(settings.foregroundColor).toBe("#1f2328");
  expect(settings.lineHeight).toBe(1.4);
  expect(settings.zoom).toBeUndefined();
  expect(settings.mermaidTheme).toBeUndefined();
  expect(settings.mermaidThemeVariables).toEqual({});
});

test("Fastmd clamps zoom changes to supported bounds", () => {
  expect(normalizeZoom(0.49)).toBeUndefined();
  expect(normalizeZoom(0.5)).toBe(0.5);
  expect(normalizeZoom(1.236)).toBe(1.24);
  expect(normalizeZoom(2.5)).toBe(2.5);
  expect(normalizeZoom(2.51)).toBeUndefined();
});

test("Fastmd derives readable document foreground colors", () => {
  expect(buildDocumentThemeVariables(parseDocumentSettings())).toEqual({
    background: "#ffffff",
    foreground: "#1f2328",
    mutedForeground: "#5e6164",
  });
  expect(buildDocumentThemeVariables(parseDocumentSettings("background: '#eeeeee'\nforeground: '#dddddd'"))).toEqual({
    background: "#eeeeee",
    foreground: "#000000",
    mutedForeground: "#434343",
  });
});

test("Fastmd uses an orange accent for interactive UI", () => {
  const css = readFileSync(resolve("src/fastmd/webview.css"), "utf8");
  expect(css).toContain("--fastmd-accent: #c2410c");
  expect(css).toContain("background: var(--fastmd-accent)");
  expect(css).toContain("border-color: var(--fastmd-accent)");
  expect(css).not.toContain("var(--vscode-descriptionForeground)");
  expect(css).not.toContain("opacity: 0.32");
});

test("Fastmd prints Japanese documents with stable pagination and typography", () => {
  const css = readFileSync(resolve("src/fastmd/webview.css"), "utf8");
  expect(css).toContain("margin: 18mm 16mm 20mm");
  expect(css).toContain("font-size: 10.5pt");
  expect(css).toContain("line-break: strict");
  expect(css).toContain("text-autospace: ideograph-alpha ideograph-numeric");
  expect(css).toContain("text-wrap: pretty");
  expect(css).toContain("body:not(.fastmd-slide-mode) thead { display: table-header-group; }");
  expect(css).toContain("body:not(.fastmd-slide-mode) table {");
  expect(css).toContain("break-inside: auto");
});

test("Fastmd allows Mermaid SVG styles in the Webview", () => {
  const source = readFileSync(resolve("src/fastmd/extension.ts"), "utf8");
  expect(source).toContain("style-src ${webview.cspSource} 'unsafe-inline'");
  expect(source).toContain("script-src 'nonce-${nonce}'");
});

test("Fastmd builds rich HTML for selected block clipboard content", () => {
  const html = buildClipboardHtml([
    '<h2>Release notes</h2>',
    '<table><tbody><tr><td>Ready</td></tr></tbody></table>',
  ], "--fastmd-foreground: #111111;");
  expect(html).toContain('data-fastmd-clipboard="true"');
  expect(html).toContain("Release notes");
  expect(html).toContain("Ready");
  expect(html).toContain("--fastmd-foreground: #111111");
  expect(html.indexOf("Release notes")).toBeLessThan(html.indexOf("Ready"));
  expect(resolveActiveSlideIndex([0, 1, 2], 2)).toBe(2);
  expect(resolveActiveSlideIndex([0, 2], 1)).toBe(0);
  expect(resolveActiveSlideIndex([], 7)).toBe(0);
  expect(resolveActiveSlideIndex([-1, Number.NaN], 7)).toBe(0);
});

test("Fastmd exports self-contained documents and Mermaid images locally", () => {
  const webview = readFileSync(resolve("src/fastmd/webview.ts"), "utf8");
  const extension = readFileSync(resolve("src/fastmd/extension.ts"), "utf8");
  const exportHost = readFileSync(resolve("src/fastmd/document-export.ts"), "utf8");
  expect(webview).toContain('data-export="html"');
  expect(webview).toContain('data-export="pdf"');
  expect(webview).toContain('data-export="png"');
  expect(webview).toContain('data-mermaid-viewer-action="copy-png"');
  expect(webview).toContain('data-mermaid-viewer-action="save-png"');
  expect(webview).toContain('type: "prepareExport"');
  expect(extension).toContain('message.type === "exportDocument"');
  expect(extension).toContain('message.type === "saveMermaidPng"');
  expect(extension).toContain('type: "exportFailed"');
  expect(extension).toContain('type: "imagePasteFailed"');
  expect(webview).toContain('message.type === "imagePasteFailed"');
  expect(exportHost).toContain("--no-pdf-header-footer");
  expect(exportHost).toContain("--screenshot=");
  expect(exportHost).toContain("--window-size=1600,900");
  expect(exportHost).not.toContain("--no-sandbox");
});

test("Fastmd exposes a complete Mermaid viewer workflow", () => {
  const webview = readFileSync(resolve("src/fastmd/webview.ts"), "utf8");
  const css = readFileSync(resolve("src/fastmd/webview.css"), "utf8");
  const extension = readFileSync(resolve("src/fastmd/extension.ts"), "utf8");
  expect(webview).toContain("data-mermaid-viewer-action=\"fit\"");
  expect(webview).toContain("data-mermaid-viewer-action=\"save-svg\"");
  expect(webview).toContain("mermaidViewerElement.showModal()");
  expect(css).toContain(".mermaid-viewer-stage.is-dragging");
  expect(extension).toContain('message.type === "saveMermaidSvg"');
  expect(extension).toContain("showSaveDialog");
  expect(extension).toContain("The current document cannot export this Mermaid SVG.");
});

test("Fastmd fits Mermaid diagrams within stable viewer bounds", () => {
  expect(fitMermaidViewerScale(800, 600, 1600, 1200)).toBeCloseTo(0.4466666667);
  expect(fitMermaidViewerScale(800, 600, 800, 2400)).toBeCloseTo(0.2233333333);
  expect(fitMermaidViewerScale(20, 20, 800, 600)).toBe(1);
  expect(clampMermaidViewerScale(0.01)).toBe(0.1);
  expect(clampMermaidViewerScale(20)).toBe(8);
  expect(clampMermaidViewerScale(Number.NaN)).toBe(1);
});

test("Fastmd keeps table widths valid when layouts are restored and resized", () => {
  expect(equalColumnWidths(3)).toEqual([33.33, 33.33, 33.34]);
  expect(normalizeTableLayout({ fit: false, columnWidths: [25, 75] }, 2)).toEqual({ fit: false, columnWidths: [25, 75] });
  expect(normalizeTableLayout({ fit: false, columnWidths: [25, 75] }, 3)).toEqual({ fit: true, columnWidths: [33.33, 33.33, 33.34] });
  expect(resizeColumnPair([25, 30, 45], 0, 10)).toEqual([35, 20, 45]);
  expect(resizeColumnPair([25, 30, 45], 0, 100)).toEqual([50, 5, 45]);
});

test("Fastmd computes heading sections and safely fits Mermaid labels", () => {
  const blocks = [
    { type: "heading", level: 1, text: "A" },
    { type: "paragraph", text: "A body" },
    { type: "heading", level: 2, text: "A child" },
    { type: "paragraph", text: "Child body" },
    { type: "heading", level: 1, text: "B" },
  ];
  expect(sectionRange(blocks, 0)).toEqual([0, 3]);
  expect([...sectionHiddenIndexes(blocks, new Set([2]))]).toEqual([3]);
  expect([...activeSectionIndexes(blocks, 2)]).toEqual([2, 3]);
  const fitted = autoFitMermaid("flowchart TD\n  A[承認待ち業務の詳細確認] --> B[完了]\n  B --> C[終端]");
  expect(fitted).toContain('A["承認待ち業務の詳細確認"]');
  expect(autoFitMermaid("flowchart TD\nA[一] --> B[二]\nB --> C[三]\nC --> D[四]\nD --> E[五]\nE --> F[六]\nF --> G[七]"))
    .toContain("flowchart LR");
});

test("Fastmd computes minimal text replacements for visual updates", () => {
  expect(minimalTextReplacement("# Title\n\nOld text\n", "# Title\n\nNew text\n"))
    .toEqual({ startOffset: 9, endOffset: 12, text: "New" });
  expect(minimalTextReplacement("same", "same")).toBeUndefined();
  expect(minimalTextReplacement("A\nB", "A\nnew\nB")).toEqual({ startOffset: 2, endOffset: 2, text: "new\n" });
});

test("Fastmd parses local code references and presentation slides", () => {
  expect(parseLocalCodeReference("./src/app.ts#L10-L25")).toEqual({ relativePath: "./src/app.ts", startLine: 10, endLine: 25 });
  expect(parseLocalCodeReference("https://example.com/app.ts")).toBeUndefined();
  expect(buildSlideIndexes([
    { type: "heading", level: 1 },
    { type: "paragraph" },
    { type: "rule" },
    { type: "heading", level: 2 },
    { type: "paragraph" },
  ])).toEqual([0, 0, -1, 1, 1]);
  expect(sanitizeMermaidOutput("```mermaid\nflowchart TD\nA --> B\n```"))
    .toBe("flowchart TD\nA --> B");
});

test("Fastmd opens local links and refreshes external file changes", () => {
  const webview = readFileSync(resolve("src/fastmd/webview.ts"), "utf8");
  const extension = readFileSync(resolve("src/fastmd/extension.ts"), "utf8");
  expect(webview).toContain('type: "openLocalLink"');
  expect(webview).toContain('data-host-action="reload"');
  expect(extension).toContain('message.type === "openLocalLink"');
  expect(extension).toContain('message.type === "reload"');
  expect(extension).toContain("createFileSystemWatcher");
});

test("Fastmd maps Git hunks and external edits to blocks", () => {
  const hunks = computeLineHunks("# A\n\nold\n", "# A\n\nnew\nextra\n");
  expect(hunks).toEqual([{
    startLine: 2,
    endLine: 3,
    headStartLine: 2,
    headEndLine: 2,
    type: "modified",
    originalText: "old",
  }]);
  expect(hunkOverlapsBlock(hunks[0], { type: "paragraph", startLine: 2, endLine: 3 })).toBe(true);
  expect(externalBlockChanges(
    [{ type: "paragraph", text: "old", startLine: 2, endLine: 2 }],
    [{ type: "paragraph", text: "new", startLine: 2, endLine: 2 }],
  )).toEqual([{ index: 0, previousBlock: { type: "paragraph", text: "old", startLine: 2, endLine: 2 } }]);
});

test("Fastmd tracks saved and session baselines alongside Git review", () => {
  const extension = readFileSync(resolve("src/fastmd/extension.ts"), "utf8");
  const webview = readFileSync(resolve("src/fastmd/webview.ts"), "utf8");
  const css = readFileSync(resolve("src/fastmd/webview.css"), "utf8");
  expect(extension).toContain('sessionDiffMode: this.hasAutoSave() ? "session" : "unsaved"');
  expect(extension).toContain("onDidSaveTextDocument");
  expect(extension).toContain('type: "sessionDiffUpdated"');
  expect(extension).toContain('type === "revertSessionBlock"');
  expect(webview).toContain('data-session-mode="unsaved"');
  expect(webview).toContain('data-action="inspect-session-diff"');
  expect(webview).toContain("Revert block");
  expect(css).toContain(".session-gutter");
  expect(css).toContain(".document-block.is-normalized .session-gutter");
});

test("Fastmd normalizes clipboard tables and supported image files", () => {
  expect(parseTsvTable("Name\tValue\nAlpha\t3\nBeta\t5")).toEqual({
    headers: ["Name", "Value"],
    rows: [["Alpha", "3"], ["Beta", "5"]],
  });
  expect(parseTsvTable("not\ta\table\nonly one row")).toBeUndefined();
  expect(normalizeHtmlTable([["Name", "Value"], ["Alpha"], ["Beta", "2"]])).toEqual({
    headers: ["Name", "Value"],
    rows: [["Alpha", ""], ["Beta", "2"]],
  });
  expect(supportedImageExtension("image/png")).toBe("png");
  expect(supportedImageExtension("image/svg+xml")).toBeUndefined();
  expect(matchesImageSignature("image/png", [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])).toBe(true);
  expect(matchesImageSignature("image/png", [0x4d, 0x5a])).toBe(false);
});

test("Fastmd finds case-insensitive text matches across rendered text nodes", () => {
  expect(findTextMatches(["Fastmd fastmd", "other"], "FASTMD")).toEqual([
    { textIndex: 0, start: 0, length: 6 },
    { textIndex: 0, start: 7, length: 6 },
  ]);
  expect(findTextMatches(["one", "two"], "   ")).toEqual([]);
  expect(findTextMatches(["a.b axb"], "a.b")).toEqual([{ textIndex: 0, start: 0, length: 3 }]);
});

test("Fastmd selects contiguous block ranges and ignores invalid indexes", () => {
  expect(selectBlockRange(new Set([2]), 4, 6, 2)).toEqual(new Set([2, 3, 4]));
  expect(normalizeBlockSelection([4, 1, 1, -1, 9], 5)).toEqual(new Set([1, 4]));
});

test("Fastmd moves and duplicates selected blocks while preserving document order", () => {
  const blocks = ["A", "B", "C", "D", "E"];
  expect(moveSelectedBlocks(blocks, new Set([1, 2]), -1)).toEqual({
    blocks: ["B", "C", "A", "D", "E"],
    selection: new Set([0, 1]),
  });
  expect(duplicateSelectedBlocks(blocks, new Set([1, 3]))).toEqual({
    blocks: ["A", "B", "B", "C", "D", "D", "E"],
    selection: new Set([2, 5]),
  });
});

test("Fastmd deletes selected blocks and keeps a useful nearby selection", () => {
  expect(deleteSelectedBlocks(["A", "B", "C", "D"], new Set([1, 2]))).toEqual({
    blocks: ["A", "D"],
    selection: new Set([1]),
  });
  expect(deleteSelectedBlocks(["A"], new Set([0]))).toEqual({ blocks: [], selection: new Set() });
});

test("Fastmd inserts clipboard blocks and keeps front matter at the document start", () => {
  const pastedBlocks = [{ type: "heading", text: "Pasted" }, { type: "paragraph", text: "Body" }];
  expect(insertBlocksAfter([{ type: "paragraph", text: "A" }], pastedBlocks, 0)).toEqual({
    blocks: [{ type: "paragraph", text: "A" }, ...pastedBlocks],
    selection: new Set([1, 2]),
  });
  expect(insertBlocksAfter(
    [{ type: "paragraph", text: "Existing" }],
    [{ type: "frontMatter", text: "title: Pasted" }, { type: "paragraph", text: "Body" }],
    0,
  )).toEqual({
    blocks: [{ type: "paragraph", text: "Existing" }, { type: "paragraph", text: "Body" }],
    selection: new Set([1]),
  });
  expect(insertBlocksAfter(
    [],
    [{ type: "paragraph", text: "Body" }, { type: "frontMatter", text: "title: Pasted" }],
    -1,
  )).toEqual({
    blocks: [{ type: "frontMatter", text: "title: Pasted" }, { type: "paragraph", text: "Body" }],
    selection: new Set([0, 1]),
  });
  expect(insertBlocksAfter(
    [],
    [
      { type: "frontMatter", text: "title: First" },
      { type: "paragraph", text: "Body" },
      { type: "frontMatter", text: "title: Second" },
    ],
    -1,
  ).blocks).toEqual([
    { type: "frontMatter", text: "title: First" },
    { type: "paragraph", text: "Body" },
  ]);
});

test("Fastmd keeps front matter at the start and avoids duplicating it", () => {
  const blocks = [
    { type: "frontMatter", text: "title: Test" },
    { type: "heading", text: "Title" },
    { type: "paragraph", text: "Body" },
  ];
  expect(moveSelectedBlocks(blocks, new Set([1]), -1)).toEqual({ blocks, selection: new Set([1]) });
  expect(moveSelectedBlocks(blocks, new Set([0]), 1)).toEqual({ blocks, selection: new Set([0]) });
  expect(duplicateSelectedBlocks(blocks, new Set([0]))).toEqual({ blocks, selection: new Set([0]) });
});

test("Fastmd exposes a persistent selected-block command bar", () => {
  const webview = readFileSync(resolve("src/fastmd/webview.ts"), "utf8");
  const css = readFileSync(resolve("src/fastmd/webview.css"), "utf8");
  expect(webview).toContain('data-selection-action="duplicate"');
  expect(webview).toContain('data-selection-action="delete"');
  expect(webview).toContain('data-selection-type');
  expect(webview).toContain('moveSelectedBlocks(blocks, selectedBlockIndexes, -1)');
  expect(css).toContain('.document-block.is-selected');
  expect(css).toContain('.selection-bar');
});

test("Fastmd copies, cuts, and pastes selected Markdown blocks", () => {
  const webview = readFileSync(resolve("src/fastmd/webview.ts"), "utf8");
  const extension = readFileSync(resolve("src/fastmd/extension.ts"), "utf8");
  const css = readFileSync(resolve("src/fastmd/webview.css"), "utf8");
  expect(webview).toContain('app.addEventListener("copy"');
  expect(webview).toContain('app.addEventListener("cut"');
  expect(webview).toContain('pasteClipboardBlocks(clipboard.getData("text/plain"))');
  expect(webview).toContain('data-selection-action="copy"');
  expect(webview).toContain('data-selection-action="cut"');
  expect(webview).toContain('data-selection-action="paste"');
  expect(webview).toContain('"text/html": new Blob([html]');
  expect(webview).toContain("buildSelectionClipboardHtml");
  expect(extension).toContain('vscode.env.clipboard.writeText(markdown)');
  expect(extension).toContain('vscode.env.clipboard.readText()');
  expect(extension).toContain('this.core.markdownToBlocks(markdown)');
  expect(css).toContain('left: -31px;');
  expect(css).toContain('padding: 36px 24px 120px 40px;');
});

test("Fastmd keeps draft blocks and formatting selection stable until edited", () => {
  const webview = readFileSync(resolve("src/fastmd/webview.ts"), "utf8");
  expect(webview).toContain('if (target.closest<HTMLElement>("[data-format]")) event.preventDefault();');
  expect(webview).toMatch(/function addBlock[\s\S]*?blocks\.splice[\s\S]*?render\(\);\s*app\.querySelectorAll/);
  expect(webview).toMatch(/owner\.block\.items\?\.splice[\s\S]*?render\(\);\s*app\.querySelectorAll/);
  expect(webview).toContain('state.textContent = draft ? "Draft" : "Synced";');
});

test("Fastmd sends only changed blocks for ordinary visual input", () => {
  const webview = readFileSync(resolve("src/fastmd/webview.ts"), "utf8");
  const extension = readFileSync(resolve("src/fastmd/extension.ts"), "utf8");
  expect(webview).toContain("queueUpdate(owner.index)");
  expect(webview).toContain('type: "update", revision, blockPatches, editGeneration');
  expect(extension).toContain("message.blockPatches");
  expect(extension).toContain("minimalTextReplacement(before, markdown)");
});

test("Fastmd reapplies edits that arrive while an earlier update is saving", () => {
  const webview = readFileSync(resolve("src/fastmd/webview.ts"), "utf8");
  const extension = readFileSync(resolve("src/fastmd/extension.ts"), "utf8");
  expect(webview).toContain('vscode.postMessage({ type: "update", revision, blocks, editGeneration });');
  expect(webview).toContain('if (message.editGeneration !== editGeneration)');
  expect(webview).toContain('if (updateTimer === undefined) scheduleUpdate();');
  expect(webview).toContain('pendingExternalDocument = message;');
  expect(webview).toContain('data-sync-conflict-action="keep"');
  expect(extension).toContain("deferred: true");
  expect(extension).toContain("editGeneration: message.editGeneration");
});

test("Fastmd WASM does not preserve empty paragraph drafts", async () => {
  const fastmd = await core();
  const markdown = fastmd.blocksToMarkdown([{ type: "paragraph", text: "" }]);
  expect(fastmd.markdownToBlocks(markdown)).toEqual([]);
});

test("Fastmd uses a variable-driven Mermaid theme by default", () => {
  expect(resolveMermaidTheme(parseDocumentSettings())).toBe("base");
  expect(resolveMermaidTheme(parseDocumentSettings("mermaid:\n  theme: forest"))).toBe("forest");
});

test("Fastmd derives readable Mermaid colors from the document appearance", () => {
  const settings = parseDocumentSettings([
    "fastmd:",
    "  background: '#101820'",
    "  foreground: '#f4f4f0'",
    "mermaid:",
    "  themeVariables:",
    "    primaryColor: '#ffcc00'",
  ].join("\n"));
  expect(buildMermaidThemeVariables(settings)).toEqual({
    background: "#101820",
    primaryColor: "#ffcc00",
    primaryTextColor: "#101820",
    primaryBorderColor: "#6b7073",
    secondaryColor: "#192128",
    secondaryTextColor: "#f4f4f0",
    tertiaryColor: "#151c24",
    tertiaryTextColor: "#f4f4f0",
    lineColor: "#a4a7a7",
    textColor: "#f4f4f0",
    nodeTextColor: "#101820",
    clusterBkg: "#192128",
    clusterBorder: "#6b7073",
    edgeLabelBackground: "#101820",
  });
});

test("Fastmd keeps Mermaid borders visible for named document colors", () => {
  const settings = parseDocumentSettings("background: white\nforeground: black");
  const variables = buildMermaidThemeVariables(settings);
  expect(variables.primaryColor).toBe("white");
  expect(variables.primaryBorderColor).toBe("black");
  expect(variables.primaryTextColor).toBe("black");
});

test("Fastmd corrects low-contrast Mermaid color overrides", () => {
  const settings = parseDocumentSettings([
    "background: '#000000'",
    "foreground: '#111111'",
    "mermaid:",
    "  themeVariables:",
    "    primaryColor: '#111111'",
    "    primaryTextColor: '#222222'",
  ].join("\n"));
  const variables = buildMermaidThemeVariables(settings);
  expect(variables.textColor).toBe("#ffffff");
  expect(variables.primaryTextColor).toBe("#ffffff");
  expect(variables.nodeTextColor).toBe("#ffffff");
});

test("Fastmd WASM parses supported Markdown blocks", async () => {
  const fastmd = await core();
  const blocks = fastmd.markdownToBlocks("# 予定\n\n本文です。\n\n```mermaid\ngraph TD\n  A --> B\n```\n\n| 項目 | 値 |\n| --- | ---: |\n| 件数 | 3 |\n");
  expect(blocks.map((block) => block.type)).toEqual(["heading", "paragraph", "code", "table"]);
  expect(blocks[2]).toMatchObject({ language: "mermaid" });
  expect(blocks[3]).toMatchObject({ alignments: ["none", "right"] });
  expect(blocks.map((block) => [block.startLine, block.endLine])).toEqual([
    [0, 0],
    [2, 2],
    [4, 7],
    [9, 11],
  ]);
});

test("Fastmd WASM serializes visual block edits to canonical Markdown", async () => {
  const fastmd = await core();
  const markdown = fastmd.blocksToMarkdown([
    { type: "heading", level: 2, text: "更新履歴" },
    { type: "paragraph", text: "内容を**更新**した。" },
    { type: "table", alignments: ["left", "right"], rows: [["日付", "件数"], ["2026-12-01", "4"]] },
  ]);
  expect(markdown).toBe("## 更新履歴\n\n内容を**更新**した。\n\n| 日付 | 件数 |\n| :--- | ---: |\n| 2026-12-01 | 4 |\n");
  expect(fastmd.markdownToBlocks(markdown)).toHaveLength(3);
});

test("Fastmd WASM separates session edits from first-edit normalization", async () => {
  const fastmd = await core();
  const diffs = fastmd.sessionDiffs(
    "# Title\n\n* Item 1\n* Item 2\n\nOriginal paragraph.\n",
    "# Title\n\n- Item 1\n- Item 2\n\nEdited paragraph.\n",
  );
  expect(diffs.map((diff) => diff.status)).toEqual(["normalized", "modified"]);
  expect(diffs[1]).toMatchObject({
    blockIndex: 2,
    startLine: 5,
    endLine: 6,
    beforeMarkdown: "Original paragraph.",
    afterMarkdown: "Edited paragraph.",
  });
});

test("Fastmd WASM processes a 2,000-block document within one second", async () => {
  const fastmd = await core();
  const markdown = Array.from({ length: 2000 }, (_, index) => `Paragraph ${index}.`).join("\n\n");
  const started = performance.now();
  const blocks = fastmd.markdownToBlocks(markdown);
  const serialized = fastmd.blocksToMarkdown(blocks);
  const elapsed = performance.now() - started;
  expect(blocks).toHaveLength(2000);
  expect(serialized.length).toBeGreaterThan(markdown.length);
  expect(elapsed).toBeLessThan(1000);
});
