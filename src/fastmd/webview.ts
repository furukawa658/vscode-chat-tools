import { normalizeHtmlTable, parseTsvTable, TableClipboardData } from "./clipboard";
import { ExternalBlockChange, hunkOverlapsBlock, LineHunk } from "./git-diff";
import { clampMermaidViewerScale, fitMermaidViewerScale } from "./mermaid-viewer";
import { activeSectionIndexes, autoFitMermaid, sectionHiddenIndexes } from "./navigation";
import { buildSlideIndexes } from "./output";
import { findTextMatches, TextMatch } from "./search";
import { deleteSelectedBlocks, duplicateSelectedBlocks, insertBlocksAfter, moveSelectedBlocks, normalizeBlockSelection, selectBlockRange } from "./selection";
import { equalColumnWidths, normalizeTableLayout, resizeColumnPair, TableLayoutState } from "./table-layout";
import { buildDocumentThemeVariables, buildMermaidThemeVariables, normalizeZoom, parseDocumentSettings, resolveMermaidTheme } from "./theme";
import { buildExportSnapshot, buildSelectionClipboardHtml, serializeSvg, svgToPngBlob } from "./webview-export";
import type { SessionBlockDiff } from "./wasm";

type Alignment = "none" | "left" | "center" | "right";
type SessionDiffMode = "unsaved" | "session";
type MermaidApi = (typeof import("mermaid"))["default"];

interface Block {
  type: string;
  text?: string;
  level?: number;
  language?: string;
  items?: string[];
  alignments?: Alignment[];
  rows?: string[][];
  startLine?: number;
  endLine?: number;
}

interface VsCodeApi {
  postMessage(message: unknown): void;
  getState<T>(): T | undefined;
  setState(value: unknown): void;
}

interface FastmdInitialState {
  revision: number;
  blocks: Block[];
  zoom: number;
  tableLayouts: Record<string, TableLayoutState>;
  gitHunks: LineHunk[];
  sessionDiffs: SessionBlockDiff[];
  sessionDiffMode: SessionDiffMode;
  hasAutoSave: boolean;
}

interface FastmdIncomingMessage {
  type?: string;
  blocks?: Block[];
  revision?: number;
  editGeneration?: number;
  deferred?: boolean;
  detail?: string;
  blockIndex?: number;
  text?: string;
  zoom?: number;
  tableLayouts?: Record<string, TableLayoutState>;
  relativePath?: string;
  webviewUri?: string;
  externalChanges?: ExternalBlockChange[];
  gitHunks?: LineHunk[];
  canConvertMermaid?: boolean;
  mermaidCode?: string;
  filePath?: string;
  startLine?: number;
  endLine?: number;
  code?: string;
  diagnosticCount?: number;
  saved?: boolean;
  cancelled?: boolean;
  preserveConflict?: boolean;
  sessionDiffs?: SessionBlockDiff[];
  diffs?: SessionBlockDiff[];
  mode?: SessionDiffMode;
  hasAutoSave?: boolean;
  requestId?: string;
  action?: "copy" | "cut";
  markdown?: string;
  success?: boolean;
  patched?: boolean;
  assets?: Record<string, string>;
  styles?: string;
  format?: "html" | "pdf" | "png";
  result?: string;
}

type FastmdBootstrap = typeof globalThis & {
  __FASTMD_INITIAL_STATE__: FastmdInitialState | null;
  __FASTMD_INITIAL_ERROR__: string;
};

declare function acquireVsCodeApi(): VsCodeApi;

const vscode = acquireVsCodeApi();
const appElement = document.querySelector<HTMLDivElement>("#app");
if (!appElement) throw new Error("Fastmd root element was not found.");
const app: HTMLDivElement = appElement;

let blocks: Block[] = [];
let revision = 0;
let editGeneration = 0;
let lastAppliedEditGeneration = 0;
let pendingExternalDocument: FastmdIncomingMessage | undefined;
let updateTimer: number | undefined;
let pendingUpdateMode: "none" | "full" | "patches" = "none";
const pendingBlockPatches = new Map<number, Block>();
let dragIndex: number | undefined;
let cancelTableResize: (() => void) | undefined;
let diagramCounter = 0;
let mermaidRenderVersion = 0;
let mermaidPromise: Promise<MermaidApi> | undefined;
let mermaidObserver: IntersectionObserver | undefined;
const renderedMermaidBlocks = new Set<number>();
let searchOpen = false;
let searchQuery = "";
let activeSearchIndex = -1;
let searchMatches: TextMatch[] = [];
let searchTargets: Array<Text | HTMLInputElement | HTMLTextAreaElement> = [];
let savedZoom = 1;
let activeZoom = 1;
let zoomToastTimer: number | undefined;
let tableLayouts: Record<string, TableLayoutState> = {};
let collapsedSections = new Set<number>();
let focusMode = false;
let focusAnchorIndex = -1;
let hiddenBlockIndexes = new Set<number>();
let focusedBlockIndexes = new Set<number>();
let gitHunks: LineHunk[] = [];
let externalChanges = new Map<number, Block | undefined>();
let sessionDiffs = new Map<number, SessionBlockDiff>();
let sessionDiffMode: SessionDiffMode = "unsaved";
let hasAutoSave = false;
let activeSessionDiffIndex = -1;
let convertibleImagePaths = new Set<string>();
let slideMode = false;
let activeSlide = 0;
let slideIndexes: number[] = [];
let codePeeks = new Map<number, { filePath: string; startLine: number; endLine: number; code: string; diagnosticCount: number }>();
let slashBlockIndex = -1;
let slashQuery = "";
let slashSelection = 0;
let selectedBlockIndexes = new Set<number>();
let selectionAnchorIndex = -1;
let clipboardRequestSequence = 0;
let clipboardNoticeTimer: number | undefined;
const pendingClipboardWrites = new Map<string, { action: "copy" | "cut"; indexes: number[]; editGeneration: number }>();
const pendingClipboardPastes = new Map<string, { blockIndex: number; editGeneration: number }>();
const pendingExportAssets = new Map<string, {
  resolve: (value: { assets: Record<string, string>; styles: string }) => void;
  reject: (error: Error) => void;
  timer: number;
}>();
let exportRequestSequence = 0;
const slashMenu = document.createElement("div");
slashMenu.className = "slash-menu";
slashMenu.hidden = true;
document.body.append(slashMenu);

let mermaidViewerBlockIndex = -1;
let mermaidViewerScale = 1;
let mermaidViewerPanX = 0;
let mermaidViewerPanY = 0;
let mermaidViewerDragging = false;
let mermaidViewerLastX = 0;
let mermaidViewerLastY = 0;
let mermaidViewerReturnTarget: HTMLElement | undefined;
const mermaidViewerElement = document.createElement("dialog");
mermaidViewerElement.className = "mermaid-viewer";
mermaidViewerElement.setAttribute("aria-label", "Mermaid diagram viewer");
mermaidViewerElement.innerHTML = `<div class="mermaid-viewer-shell">
  <div class="mermaid-viewer-toolbar">
    <strong>Mermaid</strong>
    <span class="mermaid-viewer-status" aria-live="polite" data-mermaid-viewer-status></span>
    <span class="mermaid-viewer-spacer"></span>
    <button class="icon-button" data-mermaid-viewer-action="zoom-out" type="button" title="Zoom out" aria-label="Zoom out">−</button>
    <span class="mermaid-viewer-zoom" data-mermaid-viewer-zoom>100%</span>
    <button class="icon-button" data-mermaid-viewer-action="zoom-in" type="button" title="Zoom in" aria-label="Zoom in">+</button>
    <button class="small-button" data-mermaid-viewer-action="fit" type="button" title="Fit diagram to window">Fit</button>
    <button class="small-button" data-mermaid-viewer-action="copy-png" type="button">Copy PNG</button>
    <button class="small-button" data-mermaid-viewer-action="save-png" type="button">Save PNG</button>
    <button class="primary-button" data-mermaid-viewer-action="save-svg" type="button">Save SVG</button>
    <button class="icon-button" data-mermaid-viewer-action="close" type="button" title="Close viewer" aria-label="Close viewer">×</button>
  </div>
  <div class="mermaid-viewer-stage" tabindex="0" data-mermaid-viewer-stage>
    <div class="mermaid-viewer-canvas" data-mermaid-viewer-canvas></div>
  </div>
</div>`;
document.body.append(mermaidViewerElement);

function loadMermaid(): Promise<MermaidApi> {
  return mermaidPromise ??= import("mermaid").then(({ default: mermaid }) => mermaid);
}

function frontMatterText(): string | undefined {
  return blocks.find((block) => block.type === "frontMatter")?.text;
}

function applyDocumentSettings(): ReturnType<typeof parseDocumentSettings> {
  const settings = parseDocumentSettings(frontMatterText());
  const theme = buildDocumentThemeVariables(settings);
  const root = document.documentElement;
  root.style.setProperty("--fastmd-background", theme.background);
  root.style.setProperty("--fastmd-foreground", theme.foreground);
  root.style.setProperty("--fastmd-muted-foreground", theme.mutedForeground);
  root.style.setProperty("--fastmd-line-height", String(settings.lineHeight));
  activeZoom = settings.zoom ?? savedZoom;
  root.style.setProperty("--fastmd-zoom", String(activeZoom));
  return settings;
}

function setZoom(nextZoom: number, persist = true): void {
  const normalized = normalizeZoom(nextZoom);
  if (normalized === undefined) return;
  activeZoom = normalized;
  if (persist && parseDocumentSettings(frontMatterText()).zoom === undefined) {
    savedZoom = normalized;
    vscode.postMessage({ type: "saveZoom", zoom: normalized });
  }
  document.documentElement.style.setProperty("--fastmd-zoom", String(normalized));
  const label = `${Math.round(normalized * 100)}%`;
  const indicator = app.querySelector<HTMLElement>("[data-zoom-label]");
  if (indicator) indicator.textContent = label;
  const toast = app.querySelector<HTMLElement>("[data-zoom-toast]");
  if (toast) {
    toast.textContent = label;
    toast.classList.add("is-visible");
    if (zoomToastTimer !== undefined) window.clearTimeout(zoomToastTimer);
    zoomToastTimer = window.setTimeout(() => toast.classList.remove("is-visible"), 1500);
  }
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function collectSearchTargets(): Array<Text | HTMLInputElement | HTMLTextAreaElement> {
  const canvas = app.querySelector<HTMLElement>(".document-canvas");
  if (!canvas) return [];
  const targets: Array<Text | HTMLInputElement | HTMLTextAreaElement> = [];
  const walker = document.createTreeWalker(canvas, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (node instanceof HTMLElement && node.closest(".block-controls, .table-actions, .alignment-row, .mermaid-preview")) {
        return NodeFilter.FILTER_REJECT;
      }
      if (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) return NodeFilter.FILTER_ACCEPT;
      if (node instanceof Text && node.data.length > 0) {
        return node.parentElement?.closest(".block-controls, .table-actions, .alignment-row, .mermaid-preview, style, script, defs, title, desc")
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT;
      }
      return NodeFilter.FILTER_SKIP;
    },
  });
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node instanceof Text || node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) targets.push(node);
  }
  return targets;
}

function targetText(target: Text | HTMLInputElement | HTMLTextAreaElement): string {
  return target instanceof Text ? target.data : target.value;
}

function clearSearchHighlights(): void {
  if (!("highlights" in CSS)) return;
  CSS.highlights.delete("fastmd-search");
  CSS.highlights.delete("fastmd-search-current");
}

function updateSearchStatus(): void {
  const status = app.querySelector<HTMLElement>("[data-search-count]");
  if (!status) return;
  status.textContent = searchMatches.length === 0
    ? "No results"
    : `${activeSearchIndex + 1} of ${searchMatches.length}`;
}

function showActiveSearchMatch(): void {
  if (activeSearchIndex < 0 || !searchMatches[activeSearchIndex]) return;
  const match = searchMatches[activeSearchIndex];
  const target = searchTargets[match.textIndex];
  if (!target) return;
  const scrollTarget = target instanceof Text ? target.parentElement : target;
  scrollTarget?.scrollIntoView({ block: "center", inline: "nearest" });
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
    target.setSelectionRange(match.start, match.start + match.length);
  }
}

function refreshSearch(): void {
  clearSearchHighlights();
  searchTargets = collectSearchTargets();
  searchMatches = findTextMatches(searchTargets.map(targetText), searchQuery);
  activeSearchIndex = searchMatches.length === 0
    ? -1
    : Math.min(Math.max(activeSearchIndex, 0), searchMatches.length - 1);
  if (searchMatches.length > 0 && "Highlight" in globalThis) {
    const allRanges: Range[] = [];
    const currentRanges: Range[] = [];
    searchMatches.forEach((match, index) => {
      const target = searchTargets[match.textIndex];
      if (!(target instanceof Text)) return;
      const range = document.createRange();
      range.setStart(target, match.start);
      range.setEnd(target, match.start + match.length);
      allRanges.push(range);
      if (index === activeSearchIndex) currentRanges.push(range);
    });
    if (allRanges.length > 0) CSS.highlights.set("fastmd-search", new Highlight(...allRanges));
    if (currentRanges.length > 0) CSS.highlights.set("fastmd-search-current", new Highlight(...currentRanges));
  }
  updateSearchStatus();
}

function moveSearch(direction: number): void {
  if (searchMatches.length === 0) return;
  activeSearchIndex = (activeSearchIndex + direction + searchMatches.length) % searchMatches.length;
  refreshSearch();
  showActiveSearchMatch();
}

function openSearch(): void {
  searchOpen = true;
  activeSearchIndex = 0;
  render();
  requestAnimationFrame(() => {
    const input = app.querySelector<HTMLInputElement>("[data-search-input]");
    input?.focus();
    input?.select();
  });
}

function closeSearch(): void {
  searchOpen = false;
  searchQuery = "";
  activeSearchIndex = -1;
  render();
}

function renderInline(markdown: string): string {
  return escapeHtml(markdown)
    .replace(/!\[((?:\\.|[^\]])*)\]\(([^)\s]+)\)/g, (_match, alt: string, path: string) => {
      const convert = convertibleImagePaths.has(path)
        ? `<button class="small-button image-convert" data-action="convert-image" data-image-path="${path}" type="button">Convert to Mermaid</button>`
        : "";
      return `<span class="image-block"><img data-markdown-image data-image-src="${path}" data-image-alt="${alt}" alt="${alt}">${convert}</span>`;
    })
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_match, label: string, href: string) => /^https?:\/\//i.test(href)
      ? `<a href="#" data-external-link="${href}">${label}</a>`
      : `<a href="#" data-markdown-link="${href}">${label}</a>`)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/__(.+?)__/g, "<strong>$1</strong>")
    .replace(/~~(.+?)~~/g, "<del>$1</del>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*([^*\n]+)\*/g, "<em>$1</em>")
    .replace(/_([^_\n]+)_/g, "<em>$1</em>")
    .replace(/\n/g, "<br>");
}

function headingAnchor(text: string): string {
  return text.trim().toLowerCase()
    .replace(/[^\p{Letter}\p{Number}\s-]/gu, "")
    .replace(/\s+/g, "-");
}

function navigateToAnchor(fragment: string): void {
  let decodedFragment = fragment.replace(/^#/, "");
  try {
    decodedFragment = decodeURIComponent(decodedFragment);
  } catch {
    return;
  }
  const targetIndex = blocks.findIndex((block) =>
    block.type === "heading"
    && (block.text?.trim() === decodedFragment || headingAnchor(block.text ?? "") === headingAnchor(decodedFragment)));
  if (targetIndex < 0) return;
  for (const headingIndex of [...collapsedSections]) {
    if (activeSectionIndexes(blocks, headingIndex).has(targetIndex)) collapsedSections.delete(headingIndex);
  }
  render();
  requestAnimationFrame(() => app.querySelectorAll<HTMLElement>(".document-block")[targetIndex]?.scrollIntoView({ block: "start" }));
}

function inlineToMarkdown(element: Node): string {
  if (element.nodeType === Node.TEXT_NODE) return element.textContent ?? "";
  if (!(element instanceof HTMLElement)) return "";
  if (element.classList.contains("image-block")) {
    const image = element.querySelector<HTMLImageElement>("[data-markdown-image]");
    return image ? `![${image.dataset.imageAlt ?? image.alt}](${image.dataset.imageSrc ?? ""})` : "";
  }
  if (element.matches("a[data-markdown-link], a[data-external-link]")) {
    return `[${element.textContent ?? ""}](${element.dataset.markdownLink ?? element.dataset.externalLink ?? ""})`;
  }
  const tag = element.tagName.toLowerCase();
  if (tag === "br") return "\n";
  const inner = Array.from(element.childNodes).map(inlineToMarkdown).join("");
  if (tag === "strong" || tag === "b") return `**${inner}**`;
  if (tag === "em" || tag === "i") return `*${inner}*`;
  if (tag === "del" || tag === "s") return `~~${inner}~~`;
  if (tag === "code") return `\`${inner}\``;
  if (tag === "div" || tag === "p") return `${inner}\n`;
  return inner;
}

function textForBlock(block: Block): string {
  if (Array.isArray(block.items)) return block.items.join("\n");
  if (Array.isArray(block.rows)) return block.rows.flat().join(" ");
  return block.text ?? "";
}

function convertBlock(block: Block, type: string): Block {
  if (block.type === type) return block;
  const text = textForBlock(block);
  switch (type) {
    case "frontMatter": return { type, text };
    case "heading": return { type, level: 2, text };
    case "paragraph": return { type, text };
    case "bulletList": return { type, items: text.split("\n").filter(Boolean) };
    case "numberedList": return { type, items: text.split("\n").filter(Boolean) };
    case "quote": return { type, text };
    case "code": return { type, language: "", text };
    case "table": return { type, alignments: ["none", "none"], rows: [["Column 1", "Column 2"], [text || "Value", ""]] };
    case "rule": return { type };
    default: return block;
  }
}

function emptyBlock(type: string): Block {
  return convertBlock({ type: "paragraph", text: "" }, type);
}

function blockTypeOptions(selectedTypes: Set<string>, allowFrontMatter: boolean): string {
  const options = [
    ["frontMatter", "Front matter"],
    ["paragraph", "Paragraph"],
    ["heading", "Heading"],
    ["bulletList", "Bulleted list"],
    ["numberedList", "Numbered list"],
    ["quote", "Quote"],
    ["code", "Code"],
    ["table", "Table"],
    ["rule", "Divider"],
  ] as const;
  return `<option value="" disabled ${selectedTypes.size === 1 ? "" : "selected"}>Change type</option>${options
    .filter(([value]) => value !== "frontMatter" || allowFrontMatter)
    .map(([value, label]) => `<option value="${value}" ${selectedTypes.size === 1 && selectedTypes.has(value) ? "selected" : ""}>${label}</option>`)
    .join("")}`;
}

function editableHtml(block: Block, index: number): string {
  const tag = block.type === "heading" ? `h${Math.min(6, Math.max(1, block.level ?? 2))}` : "div";
  return `<${tag} class="editable" contenteditable="plaintext-only" data-block-input="inline" spellcheck="true">${renderInline(block.text ?? "")}</${tag}>`;
}

function listHtml(block: Block, index: number): string {
  const markerTag = block.type === "numberedList" ? "ol" : "ul";
  return `<${markerTag} class="editable-list" data-list-index="${index}">${(block.items ?? []).map((item, itemIndex) => `<li contenteditable="plaintext-only" data-item-index="${itemIndex}" spellcheck="true">${renderInline(item)}</li>`).join("")}</${markerTag}>`;
}

function codeHtml(block: Block, index: number): string {
  const language = block.language ?? "";
  return `<div class="code-shell">
    <div class="code-header">
      <input class="language-input" data-code-language="${index}" value="${escapeHtml(language)}" aria-label="Code language" placeholder="language">
      <span class="code-kind">${language.toLowerCase() === "mermaid" ? "Diagram source" : "Code"}</span>
      ${language.toLowerCase() === "mermaid" ? `<div class="mermaid-actions"><button class="small-button" data-action="auto-fit-mermaid" title="Fit Mermaid labels and direction">Auto-Fit</button><button class="small-button" data-action="focus-mermaid" title="Open diagram viewer" disabled>Focus</button></div>` : ""}
    </div>
    <textarea class="code-input" data-code-input="${index}" aria-label="Code block" spellcheck="false">${escapeHtml(block.text ?? "")}</textarea>
    ${language.toLowerCase() === "mermaid" ? `<div class="mermaid-preview" data-mermaid-index="${index}" tabindex="0" aria-label="Open Mermaid diagram viewer"><span class="preview-label">Mermaid preview</span></div>` : ""}
  </div>`;
}

function mermaidViewerStage(): HTMLElement | undefined {
  return mermaidViewerElement.querySelector<HTMLElement>("[data-mermaid-viewer-stage]") ?? undefined;
}

function mermaidViewerCanvas(): HTMLElement | undefined {
  return mermaidViewerElement.querySelector<HTMLElement>("[data-mermaid-viewer-canvas]") ?? undefined;
}

function mermaidViewerSvg(): SVGSVGElement | undefined {
  return mermaidViewerCanvas()?.querySelector<SVGSVGElement>("svg") ?? undefined;
}

function setMermaidViewerStatus(message: string): void {
  const status = mermaidViewerElement.querySelector<HTMLElement>("[data-mermaid-viewer-status]");
  if (status) status.textContent = message;
}

function updateMermaidViewerTransform(): void {
  const canvas = mermaidViewerCanvas();
  const zoom = mermaidViewerElement.querySelector<HTMLElement>("[data-mermaid-viewer-zoom]");
  if (canvas) canvas.style.transform = `translate(-50%, -50%) translate(${mermaidViewerPanX}px, ${mermaidViewerPanY}px) scale(${mermaidViewerScale})`;
  if (zoom) zoom.textContent = `${Math.round(mermaidViewerScale * 100)}%`;
}

function fitMermaidViewer(): void {
  const stage = mermaidViewerStage();
  const svg = mermaidViewerSvg();
  if (!stage || !svg) return;
  const viewBox = svg.viewBox.baseVal;
  const contentWidth = viewBox.width || svg.getBoundingClientRect().width;
  const contentHeight = viewBox.height || svg.getBoundingClientRect().height;
  mermaidViewerScale = fitMermaidViewerScale(stage.clientWidth, stage.clientHeight, contentWidth, contentHeight);
  mermaidViewerPanX = 0;
  mermaidViewerPanY = 0;
  updateMermaidViewerTransform();
}

function zoomMermaidViewer(factor: number): void {
  mermaidViewerScale = clampMermaidViewerScale(mermaidViewerScale * factor);
  updateMermaidViewerTransform();
}

function openMermaidViewer(preview: HTMLElement, returnTarget?: HTMLElement): void {
  const svg = preview.querySelector<SVGSVGElement>("svg");
  const canvas = mermaidViewerCanvas();
  const index = Number(preview.dataset.mermaidIndex);
  if (!svg || !canvas || !Number.isInteger(index)) return;
  mermaidViewerBlockIndex = index;
  mermaidViewerReturnTarget = returnTarget ?? preview;
  canvas.replaceChildren(svg.cloneNode(true));
  const clonedSvg = mermaidViewerSvg();
  if (clonedSvg) {
    const viewBox = clonedSvg.viewBox.baseVal;
    if (viewBox.width > 0 && viewBox.height > 0) {
      clonedSvg.style.setProperty("width", `${viewBox.width}px`, "important");
      clonedSvg.style.setProperty("height", `${viewBox.height}px`, "important");
    }
  }
  mermaidViewerScale = 1;
  mermaidViewerPanX = 0;
  mermaidViewerPanY = 0;
  setMermaidViewerStatus("");
  updateMermaidViewerTransform();
  document.body.classList.add("mermaid-viewer-open");
  mermaidViewerElement.showModal();
  requestAnimationFrame(fitMermaidViewer);
}

function closeMermaidViewer(): void {
  if (mermaidViewerElement.open) mermaidViewerElement.close();
}

function saveMermaidViewerSvg(): void {
  const svg = mermaidViewerSvg();
  if (!svg || mermaidViewerBlockIndex < 0) return;
  const exported = svg.cloneNode(true) as SVGSVGElement;
  exported.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  const saveButton = mermaidViewerElement.querySelector<HTMLButtonElement>("[data-mermaid-viewer-action='save-svg']");
  if (saveButton) {
    saveButton.disabled = true;
    saveButton.textContent = "Saving...";
  }
  setMermaidViewerStatus("");
  vscode.postMessage({
    type: "saveMermaidSvg",
    blockIndex: mermaidViewerBlockIndex,
    svg: serializeSvg(svg),
  });
}

async function copyMermaidViewerPng(): Promise<void> {
  const svg = mermaidViewerSvg();
  if (!svg) return;
  setMermaidViewerStatus("Copying PNG...");
  try {
    const png = await svgToPngBlob(svg);
    await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
    setMermaidViewerStatus("PNG copied");
  } catch (error) {
    setMermaidViewerStatus(error instanceof Error ? error.message : "PNG copy failed");
  }
}

async function saveMermaidViewerPng(): Promise<void> {
  const svg = mermaidViewerSvg();
  if (!svg || mermaidViewerBlockIndex < 0) return;
  setMermaidViewerStatus("Preparing PNG...");
  try {
    const png = await svgToPngBlob(svg);
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("PNG encoding failed."));
      reader.readAsDataURL(png);
    });
    vscode.postMessage({
      type: "saveMermaidPng",
      blockIndex: mermaidViewerBlockIndex,
      data: dataUrl.slice(dataUrl.indexOf(",") + 1),
    });
  } catch (error) {
    setMermaidViewerStatus(error instanceof Error ? error.message : "PNG save failed");
  }
}

function resolveLocalImages(): void {
  for (const image of app.querySelectorAll<HTMLImageElement>("[data-markdown-image][data-image-src]")) {
    const relativePath = image.dataset.imageSrc ?? "";
    if (relativePath && !/^(?:https?:|data:|vscode-webview:)/i.test(relativePath)) {
      vscode.postMessage({ type: "resolveImage", relativePath });
    }
  }
}

function tableLayout(index: number, columnCount: number): TableLayoutState {
  return tableLayouts[String(index)] = normalizeTableLayout(tableLayouts[String(index)], columnCount);
}

function saveTableLayout(index: number, layout: TableLayoutState, columnCount: number): void {
  tableLayouts[String(index)] = normalizeTableLayout(layout, columnCount);
  vscode.postMessage({ type: "saveTableLayout", tableIndex: index, columnCount, layout: tableLayouts[String(index)] });
}

function resetTableLayout(index: number, columnCount: number): void {
  saveTableLayout(index, { fit: true, columnWidths: equalColumnWidths(columnCount) }, columnCount);
}

function tableHtml(block: Block, index: number): string {
  const rows = block.rows ?? [["Column"]];
  const columnCount = Math.max(1, ...rows.map((row) => row.length));
  const alignments = Array.from({ length: columnCount }, (_, columnIndex) => block.alignments?.[columnIndex] ?? "none");
  const layout = tableLayout(index, columnCount);
  const columns = `<colgroup>${layout.columnWidths.map((width) => `<col style="width:${width}%">`).join("")}</colgroup>`;
  const rowHtml = (row: string[], rowIndex: number) => `<tr>${Array.from({ length: columnCount }, (_, columnIndex) => {
    const tag = rowIndex === 0 ? "th" : "td";
    const alignmentClass = `align-${alignments[columnIndex]}`;
    const resizer = tag === "th" && columnIndex < columnCount - 1
      ? `<span class="column-resizer" data-column-resizer="${columnIndex}" contenteditable="false" title="Drag to resize column. Double-click to reset." aria-label="Resize column ${columnIndex + 1}"></span>`
      : "";
    return `<${tag} class="${alignmentClass}" contenteditable="plaintext-only" data-row="${rowIndex}" data-column="${columnIndex}" spellcheck="true">${escapeHtml(row[columnIndex] ?? "")}${resizer}</${tag}>`;
  }).join("")}</tr>`;
  return `<div class="table-shell">
    <div class="table-actions">
      <button class="small-button" data-action="toggle-table-fit" title="Toggle Fit and Scroll modes">${layout.fit ? "↔ Fit" : "⇄ Scroll"}</button>
      <button class="small-button" data-action="add-row">+ Row</button>
      <button class="small-button" data-action="add-column">+ Column</button>
      <button class="small-button" data-action="remove-row" ${rows.length <= 2 ? "disabled" : ""}>− Row</button>
      <button class="small-button" data-action="remove-column" ${columnCount <= 1 ? "disabled" : ""}>− Column</button>
    </div>
    <div class="table-scroll" data-fit="${layout.fit}"><table>${columns}${rows.map(rowHtml).join("")}</table></div>
    <div class="alignment-row">${alignments.map((alignment, columnIndex) => `<label>Col ${columnIndex + 1}<select data-alignment="${columnIndex}" aria-label="Column ${columnIndex + 1} alignment">${["none", "left", "center", "right"].map((value) => `<option value="${value}" ${alignment === value ? "selected" : ""}>${value}</option>`).join("")}</select></label>`).join("")}</div>
  </div>`;
}

function blockBody(block: Block, index: number): string {
  switch (block.type) {
    case "frontMatter": return `<div class="front-matter"><span class="block-label">YAML front matter</span>${editableHtml(block, index)}</div>`;
    case "heading": return `<div class="heading-shell"><button class="fold-button" data-action="toggle-section" title="Toggle section" aria-label="Toggle section">${collapsedSections.has(index) ? "▶" : "▼"}</button>${editableHtml(block, index)}</div>`;
    case "paragraph":
    case "quote": return block.type === "quote" ? `<blockquote>${editableHtml(block, index)}</blockquote>` : editableHtml(block, index);
    case "bulletList":
    case "numberedList": return listHtml(block, index);
    case "code": return codeHtml(block, index);
    case "table": return tableHtml(block, index);
    case "rule": return `<hr class="document-rule">`;
    default: return editableHtml(block, index);
  }
}

function sessionDiffPopover(diff: SessionBlockDiff | undefined, index: number): string {
  if (!diff || activeSessionDiffIndex !== index) return "";
  const baselineLabel = sessionDiffMode === "session" ? "Session baseline" : "Last saved";
  return `<div class="session-diff-popover" role="dialog" aria-label="Block edit history">
    <div class="session-diff-header"><strong>${escapeHtml(diff.status === "normalized" ? "Formatting only" : diff.status)}</strong><span>${escapeHtml(baselineLabel)}</span><button class="small-button" data-action="revert-session">Revert block</button><button class="icon-button" data-action="close-session-diff" aria-label="Close edit history">×</button></div>
    <div class="session-diff-columns"><div><span>Before</span><pre>${escapeHtml(diff.beforeMarkdown || "(new block)")}</pre></div><div><span>After</span><pre>${escapeHtml(diff.afterMarkdown)}</pre></div></div>
  </div>`;
}

function blockHtml(block: Block, index: number): string {
  const hidden = hiddenBlockIndexes.has(index) || (slideMode && slideIndexes[index] !== activeSlide);
  const outsideFocus = focusMode && focusedBlockIndexes.size > 0 && !focusedBlockIndexes.has(index);
  const changedExternally = externalChanges.has(index);
  const gitChanged = gitHunks.some((hunk) => hunkOverlapsBlock(hunk, block));
  const sessionDiff = sessionDiffs.get(index);
  const selected = selectedBlockIndexes.has(index);
  const hasActiveOverlay = activeSessionDiffIndex === index || changedExternally || codePeeks.has(index);
  return `<section class="document-block${selected ? " is-selected" : ""}${outsideFocus ? " is-outside-focus" : ""}${changedExternally ? " has-external-change" : ""}${gitChanged ? " has-git-change" : ""}${sessionDiff ? ` has-session-change is-${sessionDiff.status}` : ""}${hasActiveOverlay ? " has-active-overlay" : ""}" data-index="${index}" ${hidden ? "hidden" : ""}>
    ${gitChanged ? `<button class="git-gutter" data-action="revert-git" title="Revert Git changes in this block" aria-label="Revert Git changes in this block"></button>` : ""}
    ${sessionDiff ? `<button class="session-gutter" data-action="inspect-session-diff" title="Show edit history for this block" aria-label="Show edit history for this block"></button>` : ""}
    ${sessionDiffPopover(sessionDiff, index)}
    ${changedExternally ? `<div class="external-review-bar"><span>External update</span><button class="small-button" data-action="accept-external">Accept</button><button class="small-button" data-action="undo-external">Undo</button></div>` : ""}
    <button class="block-select" data-action="select-block" draggable="true" aria-pressed="${selected}" title="Select block. Shift-click for range, Ctrl/Cmd-click for multiple." aria-label="Select block ${index + 1}"><span aria-hidden="true">${selected ? "✓" : ""}</span></button>
    <div class="block-body">${blockBody(block, index)}</div>
    ${codePeeks.has(index) ? `<div class="code-peek"><div class="code-peek-header"><span>${escapeHtml(codePeeks.get(index)!.filePath)} L${codePeeks.get(index)!.startLine}-L${codePeeks.get(index)!.endLine}</span><span>${codePeeks.get(index)!.diagnosticCount} diagnostics</span><button class="icon-button" data-action="close-code-peek" aria-label="Close code preview">×</button></div><pre>${escapeHtml(codePeeks.get(index)!.code)}</pre></div>` : ""}
    <button class="add-inline" data-action="add-after" title="Add block after" aria-label="Add block after">+</button>
  </section>`;
}

function selectionActionBar(): string {
  if (selectedBlockIndexes.size === 0 || slideMode) return "";
  const selectedTypes = new Set([...selectedBlockIndexes].map((index) => blocks[index]?.type).filter((type): type is string => Boolean(type)));
  const count = selectedBlockIndexes.size;
  const first = Math.min(...selectedBlockIndexes);
  const last = Math.max(...selectedBlockIndexes);
  const hasSelectedFrontMatter = [...selectedBlockIndexes].some((index) => blocks[index]?.type === "frontMatter");
  const frontMatterAtStart = blocks[0]?.type === "frontMatter";
  const upDisabled = first === 0 || (frontMatterAtStart && first === 1);
  const downDisabled = hasSelectedFrontMatter || last === blocks.length - 1;
  return `<div class="selection-bar" role="toolbar" aria-label="Selected block actions">
    <span class="selection-count"><strong>${count}</strong> ${count === 1 ? "block" : "blocks"} selected</span>
    <select class="selection-type" data-selection-type aria-label="Change selected block type">${blockTypeOptions(selectedTypes, count === 1 && first === 0)}</select>
    <span class="selection-spacer"></span>
    <button class="icon-button" data-selection-action="up" title="Move selected blocks up (Alt+Up)" aria-label="Move selected blocks up" ${upDisabled ? "disabled" : ""}>↑</button>
    <button class="icon-button" data-selection-action="down" title="Move selected blocks down (Alt+Down)" aria-label="Move selected blocks down" ${downDisabled ? "disabled" : ""}>↓</button>
    <button class="icon-button" data-selection-action="duplicate" title="Duplicate selected blocks (Ctrl/Cmd+Shift+D)" aria-label="Duplicate selected blocks" ${hasSelectedFrontMatter ? "disabled" : ""}>⧉</button>
    <button class="icon-button" data-selection-action="copy" title="Copy selected blocks (Ctrl/Cmd+C)" aria-label="Copy selected blocks">Copy</button>
    <button class="icon-button" data-selection-action="cut" title="Cut selected blocks (Ctrl/Cmd+X)" aria-label="Cut selected blocks" ${hasSelectedFrontMatter ? "disabled" : ""}>Cut</button>
    <button class="icon-button" data-selection-action="paste" title="Paste Markdown blocks after selection (Ctrl/Cmd+V)" aria-label="Paste Markdown blocks after selection">Paste</button>
    <button class="icon-button danger" data-selection-action="delete" title="Delete selected blocks" aria-label="Delete selected blocks">×</button>
    <button class="icon-button" data-selection-action="clear" title="Clear selection (Escape)" aria-label="Clear selection">Esc</button>
  </div>`;
}

function applySelectionResult(result: { blocks: Block[]; selection: Set<number> }, focusSelection = false): void {
  blocks = result.blocks;
  selectedBlockIndexes = normalizeBlockSelection(result.selection, blocks.length);
  selectionAnchorIndex = selectedBlockIndexes.size > 0 ? Math.min(...selectedBlockIndexes) : -1;
  render();
  queueUpdate();
  if (focusSelection) {
    requestAnimationFrame(() => {
      const index = Math.min(...selectedBlockIndexes);
      app.querySelector<HTMLElement>(`.document-block[data-index="${index}"] .block-select`)?.focus();
    });
  }
}

function writeSelectedBlocksToClipboard(action: "copy" | "cut"): void {
  const indexes = [...normalizeBlockSelection(selectedBlockIndexes, blocks.length)];
  if (indexes.length === 0) return;
  if (action === "cut" && indexes.some((index) => blocks[index]?.type === "frontMatter")) return;
  const requestId = `clipboard-${++clipboardRequestSequence}`;
  pendingClipboardWrites.set(requestId, { action, indexes, editGeneration });
  showClipboardNotice("Copying selected blocks...");
  vscode.postMessage({
    type: action === "cut" ? "cutSelectedBlocks" : "copySelectedBlocks",
    requestId,
    blocks: indexes.map((index) => blocks[index]),
  });
}

async function writeRichClipboard(markdown: string, indexes: readonly number[], expectedEditGeneration: number): Promise<boolean> {
  if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") return false;
  const documentRoot = app.querySelector<HTMLElement>(".document-canvas");
  if (!documentRoot) return false;
  const selected = indexes
    .map((index) => documentRoot.querySelector<HTMLElement>(`.document-block[data-index="${index}"]`))
    .filter((block): block is HTMLElement => Boolean(block));
  await renderMermaidPreviews(selected.flatMap((block) => [...block.querySelectorAll<HTMLElement>("[data-mermaid-index]")]));
  if (expectedEditGeneration !== editGeneration) return false;
  const clipboardRoot = document.createElement("div");
  for (const block of selected) clipboardRoot.append(block.cloneNode(true));
  const relativePaths = [...clipboardRoot.querySelectorAll<HTMLImageElement>("img[data-image-src]")]
    .map((image) => image.dataset.imageSrc ?? "")
    .filter(Boolean);
  const assets = relativePaths.length > 0 ? (await requestExportAssets(relativePaths)).assets : {};
  const html = buildSelectionClipboardHtml(
    clipboardRoot,
    indexes,
    document.documentElement.getAttribute("style") ?? "",
    assets,
  );
  await navigator.clipboard.write([new ClipboardItem({
    "text/plain": new Blob([markdown], { type: "text/plain" }),
    "text/html": new Blob([html], { type: "text/html" }),
  })]);
  return true;
}

function pasteClipboardBlocks(markdown?: string): void {
  if (selectedBlockIndexes.size === 0) return;
  const requestId = `paste-${++clipboardRequestSequence}`;
  const blockIndex = Math.max(...selectedBlockIndexes);
  pendingClipboardPastes.set(requestId, { blockIndex, editGeneration });
  vscode.postMessage({
    type: "parseClipboardBlocks",
    requestId,
    markdown,
    blockIndex,
  });
}

function showClipboardNotice(message: string): void {
  const status = app.querySelector<HTMLElement>('.clipboard-status');
  if (!status) return;
  status.textContent = message;
  if (clipboardNoticeTimer !== undefined) window.clearTimeout(clipboardNoticeTimer);
  clipboardNoticeTimer = window.setTimeout(() => {
    const current = app.querySelector<HTMLElement>('.clipboard-status');
    if (current) current.textContent = "";
  }, 1800);
}

function sameSelection(left: readonly number[], right: readonly number[]): boolean {
  return left.length === right.length && left.every((index, offset) => index === right[offset]);
}

function setMermaidFocusEnabled(preview: HTMLElement, enabled: boolean): void {
  const button = preview.closest<HTMLElement>(".document-block")?.querySelector<HTMLButtonElement>("[data-action='focus-mermaid']");
  if (button) button.disabled = !enabled;
}

async function renderMermaidPreviews(previewTargets?: Iterable<HTMLElement>): Promise<void> {
  const previews = Array.from(previewTargets ?? app.querySelectorAll<HTMLElement>("[data-mermaid-index]"));
  if (!previews.length) return;
  const renderVersion = ++mermaidRenderVersion;
  const settings = parseDocumentSettings(frontMatterText());
  try {
    const mermaid = await loadMermaid();
    if (renderVersion !== mermaidRenderVersion) return;
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      suppressErrorRendering: true,
      flowchart: { htmlLabels: false },
      theme: resolveMermaidTheme(settings),
      themeVariables: buildMermaidThemeVariables(settings),
    });
    for (const preview of previews) {
      const index = Number(preview.dataset.mermaidIndex);
      const source = blocks[index]?.text?.trim() ?? "";
      if (!source) {
        clearSearchHighlights();
        preview.textContent = "Enter Mermaid source to preview the diagram.";
        setMermaidFocusEnabled(preview, false);
        continue;
      }
      try {
        const id = `fastmd-mermaid-${diagramCounter++}`;
        const result = await mermaid.render(id, source);
        if (renderVersion !== mermaidRenderVersion) return;
        clearSearchHighlights();
        preview.innerHTML = `<span class="preview-label">Mermaid preview</span>${result.svg}`;
        renderedMermaidBlocks.add(index);
        setMermaidFocusEnabled(preview, true);
      } catch (error) {
        if (renderVersion !== mermaidRenderVersion) return;
        clearSearchHighlights();
        setMermaidFocusEnabled(preview, false);
        preview.replaceChildren();
        const message = document.createElement("p");
        message.className = "preview-error";
        message.textContent = error instanceof Error ? error.message : "Invalid Mermaid diagram.";
        preview.append(message);
      }
    }
    refreshSearch();
  } catch (error) {
    if (renderVersion !== mermaidRenderVersion) return;
    clearSearchHighlights();
    for (const preview of previews) {
      setMermaidFocusEnabled(preview, false);
      preview.replaceChildren();
      const message = document.createElement("p");
      message.className = "preview-error";
      message.textContent = error instanceof Error ? error.message : "Mermaid could not be loaded.";
      preview.append(message);
    }
    refreshSearch();
  }
}

function observeMermaidPreviews(): void {
  mermaidObserver?.disconnect();
  renderedMermaidBlocks.clear();
  mermaidObserver = new IntersectionObserver((entries) => {
    const visible = entries
      .filter((entry) => entry.isIntersecting)
      .map((entry) => entry.target as HTMLElement)
      .filter((preview) => !renderedMermaidBlocks.has(Number(preview.dataset.mermaidIndex)));
    if (visible.length) void renderMermaidPreviews(visible);
  }, { rootMargin: "240px 0px" });
  for (const preview of app.querySelectorAll<HTMLElement>("[data-mermaid-index]")) {
    mermaidObserver.observe(preview);
  }
}

function render(): void {
  applyDocumentSettings();
  selectedBlockIndexes = normalizeBlockSelection(selectedBlockIndexes, blocks.length);
  hiddenBlockIndexes = sectionHiddenIndexes(blocks, collapsedSections);
  focusedBlockIndexes = focusMode ? activeSectionIndexes(blocks, focusAnchorIndex) : new Set();
  slideIndexes = buildSlideIndexes(blocks);
  activeSlide = Math.min(activeSlide, Math.max(0, ...slideIndexes.filter((index) => index >= 0)));
  const outlineItems = blocks.map((block, index) => ({ block, index }))
    .filter(({ block }) => block.type === "heading" && (block.level ?? 1) <= 3);
  app.innerHTML = `<header class="editor-toolbar">
    <div class="brand"><span class="brand-mark">F</span><strong>Fastmd</strong><span class="save-state${pendingExternalDocument || hasTransientDraft() ? " pending" : ""}" id="save-state">${pendingExternalDocument ? "Conflict" : hasTransientDraft() ? "Draft" : "Synced"}</span><span class="clipboard-status" aria-live="polite"></span></div>
    <div class="format-tools" role="toolbar" aria-label="Inline formatting">
      <button class="icon-button" data-format="bold" title="Bold (Ctrl+B)" aria-label="Bold">B</button>
      <button class="icon-button italic" data-format="italic" title="Italic (Ctrl+I)" aria-label="Italic">I</button>
      <button class="icon-button code-format" data-format="code" title="Inline code" aria-label="Inline code">&lt;/&gt;</button>
      <span class="toolbar-divider"></span>
      <button class="icon-button" data-host-action="undo" title="Undo" aria-label="Undo">↶</button>
      <button class="icon-button" data-host-action="redo" title="Redo" aria-label="Redo">↷</button>
      <button class="icon-button" data-host-action="reload" title="Reload from disk" aria-label="Reload from disk">↻</button>
      <button class="icon-button" data-zoom-action="out" title="Zoom out" aria-label="Zoom out">−</button>
      <button class="zoom-label" data-zoom-action="reset" data-zoom-label title="Reset zoom" aria-label="Reset zoom">${Math.round(activeZoom * 100)}%</button>
      <button class="icon-button" data-zoom-action="in" title="Zoom in" aria-label="Zoom in">+</button>
      <button class="small-button" data-search-action="open" title="Find in document (Ctrl+F)">Find</button>
      <span class="session-mode-control" role="group" aria-label="Edit history baseline" title="${hasAutoSave ? "Auto Save is enabled" : "Manual save is enabled"}">
        <button class="small-button${sessionDiffMode === "unsaved" ? " is-active" : ""}" data-session-mode="unsaved">Last Saved${sessionDiffMode === "unsaved" && sessionDiffs.size ? ` <span class="history-count">${sessionDiffs.size}</span>` : ""}</button>
        <button class="small-button${sessionDiffMode === "session" ? " is-active" : ""}" data-session-mode="session">Session${sessionDiffMode === "session" && sessionDiffs.size ? ` <span class="history-count">${sessionDiffs.size}</span>` : ""}</button>
        <button class="icon-button" data-session-action="reset" title="Reset Session baseline" aria-label="Reset Session baseline">↺</button>
      </span>
      <button class="small-button${focusMode ? " is-active" : ""}" data-view-action="focus" title="Toggle focus mode">Focus</button>
      <button class="small-button${slideMode ? " is-active" : ""}" data-view-action="present" title="Present document">Present</button>
      <details class="export-menu">
        <summary class="small-button">Export</summary>
        <div class="export-menu-popover">
          <button class="small-button" data-export="html">Self-contained HTML</button>
          <button class="small-button" data-export="pdf">PDF</button>
          ${slideMode ? `<button class="small-button" data-export="png">Current slide PNG</button>` : ""}
        </div>
      </details>
      <button class="primary-button" data-host-action="add">+ Add block</button>
    </div>
    <button class="zoom-toast" data-zoom-toast data-zoom-action="reset" title="Reset zoom" aria-label="Reset zoom"></button>
    <div class="find-widget" role="search" ${searchOpen ? "" : "hidden"}>
      <input data-search-input type="search" value="${escapeHtml(searchQuery)}" aria-label="Find in document" placeholder="Find in document">
      <span class="find-count" data-search-count>No results</span>
      <button class="icon-button" data-search-action="previous" title="Previous match" aria-label="Previous match">↑</button>
      <button class="icon-button" data-search-action="next" title="Next match" aria-label="Next match">↓</button>
      <button class="icon-button" data-search-action="close" title="Close search" aria-label="Close search">×</button>
    </div>
  </header>
  ${pendingExternalDocument ? `<div class="sync-conflict-bar"><span>Changes arrived outside Fastmd. Your visual edits are preserved.</span><span class="sync-conflict-spacer"></span><button class="small-button" data-sync-conflict-action="load">Load external</button><button class="primary-button" data-sync-conflict-action="keep">Keep my edits</button></div>` : ""}
  <main class="document-canvas${slideMode ? " slide-mode" : ""}${selectedBlockIndexes.size > 0 ? " has-selection" : ""}" aria-label="Markdown document">
    ${blocks.length ? blocks.map(blockHtml).join("") : `<button class="empty-document" data-host-action="add">Add the first block</button>`}
  </main>
  ${selectionActionBar()}
  ${slideMode ? `<div class="slide-hud"><button class="icon-button" data-slide-action="previous" aria-label="Previous slide">←</button><span>${activeSlide + 1} / ${Math.max(1, slideIndexes.filter((index) => index >= 0).reduce((maximum, index) => Math.max(maximum, index + 1), 0))}</span><button class="icon-button" data-slide-action="next" aria-label="Next slide">→</button><button class="small-button" data-slide-action="exit">Exit</button></div>` : ""}
  ${outlineItems.length >= 2 && !slideMode ? `<nav class="outline-minimap" aria-label="Document outline">${outlineItems.map(({ block, index }) => `<button class="outline-item level-${block.level ?? 1}" data-outline-index="${index}" title="${escapeHtml(block.text ?? "")}"><span></span><strong>${escapeHtml(block.text ?? "")}</strong></button>`).join("")}</nav>` : ""}`;
  refreshSearch();
  resolveLocalImages();
  observeMermaidPreviews();
}

function requestExportAssets(relativePaths: string[]): Promise<{ assets: Record<string, string>; styles: string }> {
  const requestId = `export-${++exportRequestSequence}`;
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      pendingExportAssets.delete(requestId);
      reject(new Error("Fastmd could not prepare export assets."));
    }, 15_000);
    pendingExportAssets.set(requestId, { resolve, reject, timer });
    vscode.postMessage({ type: "prepareExport", requestId, relativePaths });
  });
}

async function exportDocument(format: "html" | "pdf" | "png"): Promise<void> {
  const documentRoot = app.querySelector<HTMLElement>(".document-canvas");
  if (!documentRoot) return;
  const buttons = [...app.querySelectorAll<HTMLButtonElement>("[data-export]")];
  buttons.forEach((button) => { button.disabled = true; });
  try {
    await renderMermaidPreviews(app.querySelectorAll<HTMLElement>("[data-mermaid-index]"));
    const exportRoot = documentRoot.cloneNode(true) as HTMLElement;
    const exportSlideIndexes = [...slideIndexes];
    const exportSlideMode = slideMode;
    const exportActiveSlide = activeSlide;
    const exportRootStyle = document.documentElement.getAttribute("style") ?? "";
    const exportTitle = blocks.find((block) => block.type === "heading")?.text?.trim() || "Fastmd document";
    const relativePaths = [...exportRoot.querySelectorAll<HTMLImageElement>("img[data-image-src]")]
      .map((image) => image.dataset.imageSrc ?? "")
      .filter(Boolean);
    const prepared = await requestExportAssets(relativePaths);
    const html = buildExportSnapshot(exportRoot, {
      title: exportTitle,
      rootStyle: exportRootStyle,
      styles: prepared.styles,
      slideIndexes: exportSlideIndexes,
      slideMode: exportSlideMode,
      imageAssets: prepared.assets,
      includeViewerScript: format === "html",
      activeSlide: exportActiveSlide,
    });
    vscode.postMessage({ type: "exportDocument", format, html });
  } catch (error) {
    const status = app.querySelector<HTMLElement>(".clipboard-status");
    if (status) status.textContent = error instanceof Error ? error.message : "Export failed.";
  } finally {
    buttons.forEach((button) => { button.disabled = false; });
  }
}

function scheduleUpdate(): void {
  const state = app.querySelector<HTMLElement>("#save-state");
  if (state) {
    state.textContent = pendingExternalDocument ? "Conflict" : "Updating";
    state.classList.add("pending");
  }
  if (pendingExternalDocument) return;
  if (updateTimer !== undefined) window.clearTimeout(updateTimer);
  updateTimer = window.setTimeout(() => {
    updateTimer = undefined;
    const mode = pendingUpdateMode;
    const blockPatches = [...pendingBlockPatches].map(([index, block]) => ({ index, block }));
    pendingUpdateMode = "none";
    pendingBlockPatches.clear();
    if (mode === "patches") {
      vscode.postMessage({ type: "update", revision, blockPatches, editGeneration });
    } else {
      vscode.postMessage({ type: "update", revision, blocks, editGeneration });
    }
  }, 160);
  vscode.setState({ blocks, revision });
}

function queueUpdate(blockIndex?: number): void {
  editGeneration += 1;
  if (blockIndex !== undefined && blocks[blockIndex] && pendingUpdateMode !== "full") {
    pendingUpdateMode = "patches";
    pendingBlockPatches.set(blockIndex, structuredClone(blocks[blockIndex]));
  } else {
    pendingUpdateMode = "full";
    pendingBlockPatches.clear();
  }
  scheduleUpdate();
}

function blockFromElement(element: HTMLElement): { index: number; block: Block } | undefined {
  const owner = element.closest<HTMLElement>(".document-block");
  if (!owner) return undefined;
  const index = Number(owner.dataset.index);
  const block = blocks[index];
  return block ? { index, block } : undefined;
}

function applyInlineFormat(format: "bold" | "italic" | "code"): void {
  const selection = window.getSelection();
  const target = app.querySelector<HTMLElement>(".editable:focus, .editable-list li:focus");
  if (!target || !selection || selection.rangeCount === 0) return;
  const range = selection.getRangeAt(0).cloneRange();
  const text = range.toString();
  const marker = format === "bold" ? "**" : format === "italic" ? "*" : "`";
  const replacement = document.createTextNode(`${marker}${text || "text"}${marker}`);
  range.deleteContents();
  range.insertNode(replacement);
  const caret = document.createRange();
  caret.setStartAfter(replacement);
  caret.collapse(true);
  selection.removeAllRanges();
  selection.addRange(caret);
  target.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText" }));
}

function addBlock(afterIndex = blocks.length - 1, type = "paragraph"): void {
  blocks.splice(afterIndex + 1, 0, emptyBlock(type));
  render();
  app.querySelectorAll<HTMLElement>(".document-block")[afterIndex + 1]?.querySelector<HTMLElement>("[contenteditable], textarea, input")?.focus();
}

function hasTransientDraft(): boolean {
  return blocks.some((block) => {
    if (block.type === "bulletList" || block.type === "numberedList") {
      return !block.items?.length || block.items.some((item) => !item.trim());
    }
    return (block.type === "paragraph" || block.type === "heading" || block.type === "quote")
      && !(block.text ?? "").trim();
  });
}

interface SlashItem {
  id: string;
  label: string;
  create(): Block;
}

const slashItems: SlashItem[] = [
  { id: "h1", label: "Heading 1", create: () => ({ type: "heading", level: 1, text: "" }) },
  { id: "h2", label: "Heading 2", create: () => ({ type: "heading", level: 2, text: "" }) },
  { id: "code", label: "Code", create: () => ({ type: "code", language: "", text: "" }) },
  { id: "table", label: "Table 3 x 3", create: () => ({ type: "table", alignments: ["none", "none", "none"], rows: [["Column 1", "Column 2", "Column 3"], ["", "", ""], ["", "", ""]] }) },
  { id: "mermaid", label: "Mermaid", create: () => ({ type: "code", language: "mermaid", text: "flowchart TD\n  A[Start] --> B[End]" }) },
  { id: "quote", label: "Quote", create: () => ({ type: "quote", text: "" }) },
];

function filteredSlashItems(): SlashItem[] {
  const query = slashQuery.slice(1).toLowerCase();
  return slashItems.filter((item) => item.id.includes(query) || item.label.toLowerCase().includes(query));
}

function closeSlashMenu(): void {
  slashBlockIndex = -1;
  slashQuery = "";
  slashSelection = 0;
  slashMenu.hidden = true;
}

function commitSlashItem(): void {
  const item = filteredSlashItems()[slashSelection];
  if (!item || slashBlockIndex < 0) return;
  const block = item.create();
  blocks[slashBlockIndex] = block;
  const focusIndex = slashBlockIndex;
  closeSlashMenu();
  render();
  if (textForBlock(block).trim()) queueUpdate();
  app.querySelectorAll<HTMLElement>(".document-block")[focusIndex]?.querySelector<HTMLElement>("[contenteditable], textarea, input")?.focus();
}

function updateSlashMenu(target: HTMLElement, index: number, text: string): void {
  if (!/^\/\S*$/.test(text)) {
    closeSlashMenu();
    return;
  }
  slashBlockIndex = index;
  slashQuery = text;
  slashSelection = 0;
  const items = filteredSlashItems();
  if (items.length === 0) {
    closeSlashMenu();
    return;
  }
  const rect = target.getBoundingClientRect();
  slashMenu.style.left = `${rect.left}px`;
  slashMenu.style.top = `${rect.bottom + 4}px`;
  slashMenu.innerHTML = items.map((item, itemIndex) => `<button class="slash-item${itemIndex === slashSelection ? " is-selected" : ""}" data-slash-index="${itemIndex}" type="button"><strong>${item.label}</strong><span>/${item.id}</span></button>`).join("");
  slashMenu.hidden = false;
}

function tableBlockFromClipboard(data: TableClipboardData): Block {
  return {
    type: "table",
    alignments: data.headers.map(() => "none"),
    rows: [data.headers, ...data.rows],
  };
}

function insertClipboardTable(data: TableClipboardData, afterIndex: number): void {
  blocks.splice(afterIndex + 1, 0, tableBlockFromClipboard(data));
  closeSlashMenu();
  render();
  queueUpdate();
}

function tableFromHtml(html: string): TableClipboardData | undefined {
  const documentNode = new DOMParser().parseFromString(html, "text/html");
  const table = documentNode.querySelector("table");
  if (!table) return undefined;
  const matrix = Array.from(table.querySelectorAll("tr")).map((row) =>
    Array.from(row.querySelectorAll("th, td")).map((cell) => cell.textContent ?? ""));
  return normalizeHtmlTable(matrix);
}

app.addEventListener("focusin", (event) => {
  if (!(event.target instanceof HTMLElement) || !focusMode) return;
  const owner = blockFromElement(event.target);
  if (!owner) return;
  focusAnchorIndex = owner.index;
  focusedBlockIndexes = activeSectionIndexes(blocks, focusAnchorIndex);
  app.querySelectorAll<HTMLElement>(".document-block").forEach((block) => {
    const index = Number(block.dataset.index);
    block.classList.toggle("is-outside-focus", focusedBlockIndexes.size > 0 && !focusedBlockIndexes.has(index));
  });
});

app.addEventListener("mousedown", (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  if (target.closest<HTMLElement>("[data-format]")) event.preventDefault();
});

app.addEventListener("input", (event) => {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;
  if (target instanceof HTMLInputElement && target.matches("[data-search-input]")) {
    searchQuery = target.value;
    activeSearchIndex = 0;
    refreshSearch();
    showActiveSearchMatch();
    return;
  }
  const owner = blockFromElement(target);
  if (!owner) return;
  codePeeks.delete(owner.index);
  const { block } = owner;
  if (target.matches("[data-block-input='inline']")) {
    block.text = inlineToMarkdown(target).replace(/\n$/, "");
    if (block.type === "paragraph") updateSlashMenu(target, owner.index, block.text);
    else closeSlashMenu();
  }
  if (target.matches("[data-item-index]")) {
    const items = block.items ??= [];
    items[Number(target.dataset.itemIndex)] = inlineToMarkdown(target);
  }
  if (target instanceof HTMLTextAreaElement && target.matches("[data-code-input]")) block.text = target.value;
  if (target instanceof HTMLInputElement && target.matches("[data-code-language]")) block.language = target.value;
  if (target.matches("[data-row][data-column]")) {
    const row = Number(target.dataset.row);
    const column = Number(target.dataset.column);
    block.rows ??= [[""]];
    block.rows[row] ??= [];
    block.rows[row][column] = target.textContent ?? "";
  }
  if (block.type === "frontMatter") {
    applyDocumentSettings();
    window.setTimeout(() => observeMermaidPreviews(), 180);
  }
  queueUpdate(owner.index);
  if (searchOpen) refreshSearch();
  if (target.matches("[data-code-input]") && block.language?.toLowerCase() === "mermaid") {
    const preview = target.closest<HTMLElement>(".document-block")?.querySelector<HTMLElement>("[data-mermaid-index]");
    if (preview) window.setTimeout(() => void renderMermaidPreviews([preview]), 180);
  }
});

app.addEventListener("change", (event) => {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;
  if (target instanceof HTMLSelectElement && target.matches("[data-selection-type]") && target.value) {
    if (target.value === "frontMatter" && (selectedBlockIndexes.size !== 1 || !selectedBlockIndexes.has(0))) return;
    blocks = blocks.map((block, index) => selectedBlockIndexes.has(index) ? convertBlock(block, target.value) : block);
    render();
    if (!hasTransientDraft()) queueUpdate();
    return;
  }
  const owner = blockFromElement(target);
  if (!owner) return;
  if (target instanceof HTMLSelectElement && target.dataset.alignment !== undefined) {
    owner.block.alignments ??= [];
    owner.block.alignments[Number(target.dataset.alignment)] = target.value as Alignment;
  }
  if (target instanceof HTMLInputElement && target.matches("[data-code-language]")) owner.block.language = target.value;
  render();
  queueUpdate();
});

app.addEventListener("keydown", (event) => {
  const mermaidPreview = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-mermaid-index]") : null;
  if ((event.key === "Enter" || event.key === " ") && mermaidPreview) {
    event.preventDefault();
    openMermaidViewer(mermaidPreview, mermaidPreview);
    return;
  }
  if (slideMode) {
    if (event.key === "ArrowRight" || event.key === "PageDown" || event.key === " ") {
      event.preventDefault();
      activeSlide = Math.min(activeSlide + 1, Math.max(0, ...slideIndexes.filter((index) => index >= 0)));
      render();
      return;
    }
    if (event.key === "ArrowLeft" || event.key === "PageUp") {
      event.preventDefault();
      activeSlide = Math.max(0, activeSlide - 1);
      render();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      slideMode = false;
      render();
      return;
    }
  }
  if (!slashMenu.hidden) {
    const itemCount = filteredSlashItems().length;
    if (itemCount === 0) {
      closeSlashMenu();
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      slashSelection = (slashSelection + (event.key === "ArrowDown" ? 1 : itemCount - 1)) % itemCount;
      const activeItem = slashMenu.querySelectorAll<HTMLElement>(".slash-item");
      activeItem.forEach((item, index) => item.classList.toggle("is-selected", index === slashSelection));
      return;
    }
    if (event.key === "Enter" || event.key === "Tab") {
      event.preventDefault();
      commitSlashItem();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      closeSlashMenu();
      return;
    }
  }
  if ((event.ctrlKey || event.metaKey) && !event.altKey) {
    if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      setZoom(activeZoom + 0.1);
      return;
    }
    if (event.key === "-") {
      event.preventDefault();
      setZoom(activeZoom - 0.1);
      return;
    }
    if (event.key === "0") {
      event.preventDefault();
      setZoom(1);
      return;
    }
  }
  const editableTarget = event.target instanceof Element
    ? event.target.closest("[contenteditable='true'], [contenteditable='plaintext-only'], input, textarea, select")
    : null;
  if (selectedBlockIndexes.size > 0 && event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
    event.preventDefault();
    applySelectionResult(moveSelectedBlocks(blocks, selectedBlockIndexes, event.key === "ArrowUp" ? -1 : 1), true);
    return;
  }
  if (selectedBlockIndexes.size > 0 && !editableTarget && (event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "d") {
    event.preventDefault();
    applySelectionResult(duplicateSelectedBlocks(blocks, selectedBlockIndexes), true);
    return;
  }
  if (selectedBlockIndexes.size > 0 && !editableTarget && (event.key === "Delete" || event.key === "Backspace")) {
    event.preventDefault();
    applySelectionResult(deleteSelectedBlocks(blocks, selectedBlockIndexes), true);
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
    event.preventDefault();
    openSearch();
    return;
  }
  if (event.key === "Escape" && selectedBlockIndexes.size > 0 && !searchOpen) {
    event.preventDefault();
    selectedBlockIndexes.clear();
    selectionAnchorIndex = -1;
    render();
    return;
  }
  if (event.key === "Escape" && searchOpen) {
    event.preventDefault();
    closeSearch();
    return;
  }
  const searchInput = event.target instanceof HTMLInputElement && event.target.matches("[data-search-input]")
    ? event.target
    : undefined;
  if (event.key === "Enter" && searchInput) {
    event.preventDefault();
    moveSearch(event.shiftKey ? -1 : 1);
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "b") {
    event.preventDefault();
    applyInlineFormat("bold");
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "i") {
    event.preventDefault();
    applyInlineFormat("italic");
  }
  const target = event.target;
  if (event.key === "Enter" && target instanceof HTMLElement && target.matches("[data-item-index]")) {
    event.preventDefault();
    const owner = blockFromElement(target);
    if (!owner) return;
    const itemIndex = Number(target.dataset.itemIndex);
    owner.block.items?.splice(itemIndex + 1, 0, "");
    render();
    app.querySelectorAll<HTMLElement>(".document-block")[owner.index]?.querySelectorAll<HTMLElement>("[data-item-index]")[itemIndex + 1]?.focus();
  }
  if (event.key === "Tab" && target instanceof HTMLTextAreaElement && target.matches("[data-code-input]")) {
    event.preventDefault();
    const start = target.selectionStart;
    target.setRangeText("  ", start, target.selectionEnd, "end");
    target.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText" }));
  }
});

app.addEventListener("click", (event) => {
  const mermaidSvg = event.target instanceof Element ? event.target.closest<SVGSVGElement>(".mermaid-preview svg") : null;
  const preview = mermaidSvg?.closest<HTMLElement>("[data-mermaid-index]");
  if (mermaidSvg && preview) {
    event.preventDefault();
    openMermaidViewer(preview, preview);
    return;
  }
  const target = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-outline-index]") : null;
  if (!target) return;
  event.preventDefault();
  const targetIndex = Number(target.dataset.outlineIndex);
  for (const headingIndex of [...collapsedSections]) {
    const hidden = activeSectionIndexes(blocks, headingIndex);
    if (hidden.has(targetIndex)) collapsedSections.delete(headingIndex);
  }
  render();
  requestAnimationFrame(() => app.querySelectorAll<HTMLElement>(".document-block")[targetIndex]?.scrollIntoView({ block: "start" }));
});

slashMenu.addEventListener("mousedown", (event) => {
  const target = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-slash-index]") : null;
  if (!target) return;
  event.preventDefault();
  slashSelection = Number(target.dataset.slashIndex);
  commitSlashItem();
});

app.addEventListener("paste", (event) => {
  const target = event.target;
  if (!(target instanceof HTMLElement) || target.closest("pre, code, textarea, input")) return;
  const clipboard = event.clipboardData;
  if (!clipboard) return;
  const owner = blockFromElement(target);
  const afterIndex = owner?.index ?? blocks.length - 1;
  const image = Array.from(clipboard.files).find((file) => file.type.startsWith("image/"));
  if (image) {
    event.preventDefault();
    void image.arrayBuffer().then((buffer) => {
      vscode.postMessage({
        type: "pasteImage",
        blockIndex: afterIndex,
        mimeType: image.type,
        bytes: Array.from(new Uint8Array(buffer)),
      });
    });
    return;
  }
  const table = tableFromHtml(clipboard.getData("text/html")) ?? parseTsvTable(clipboard.getData("text/plain"));
  if (table) {
    event.preventDefault();
    insertClipboardTable(table, afterIndex);
    return;
  }
  const editingText = target.closest("[contenteditable='true'], [contenteditable='plaintext-only'], input, select, textarea, code, pre");
  if (selectedBlockIndexes.size > 0 && !editingText) {
    event.preventDefault();
    pasteClipboardBlocks(clipboard.getData("text/plain"));
  }
});

app.addEventListener("copy", (event) => {
  const target = event.target;
  const editingText = target instanceof Element
    ? target.closest("[contenteditable='true'], [contenteditable='plaintext-only'], input, select, textarea, code, pre")
    : null;
  if (selectedBlockIndexes.size === 0 || editingText) return;
  event.preventDefault();
  writeSelectedBlocksToClipboard("copy");
});

app.addEventListener("cut", (event) => {
  const target = event.target;
  const editingText = target instanceof Element
    ? target.closest("[contenteditable='true'], [contenteditable='plaintext-only'], input, select, textarea, code, pre")
    : null;
  if (selectedBlockIndexes.size === 0 || editingText) return;
  event.preventDefault();
  writeSelectedBlocksToClipboard("cut");
});

app.addEventListener("click", (event) => {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;
  const conflictAction = target.closest<HTMLElement>("[data-sync-conflict-action]")?.dataset.syncConflictAction;
  if (conflictAction && pendingExternalDocument) {
    const incoming = pendingExternalDocument;
    pendingExternalDocument = undefined;
    revision = incoming.revision ?? revision;
    if (conflictAction === "load") {
      blocks = Array.isArray(incoming.blocks) ? incoming.blocks : [];
      savedZoom = normalizeZoom(incoming.zoom ?? savedZoom) ?? savedZoom;
      tableLayouts = incoming.tableLayouts ?? {};
      gitHunks = incoming.gitHunks ?? [];
      externalChanges = new Map((incoming.externalChanges ?? []).map((change) => [change.index, change.previousBlock as Block | undefined]));
      lastAppliedEditGeneration = editGeneration;
      render();
    } else {
      render();
      queueUpdate();
    }
    return;
  }
  const selectionAction = target.closest<HTMLElement>("[data-selection-action]");
  if (selectionAction) {
    const action = selectionAction.dataset.selectionAction;
    if (action === "up") applySelectionResult(moveSelectedBlocks(blocks, selectedBlockIndexes, -1), true);
    if (action === "down") applySelectionResult(moveSelectedBlocks(blocks, selectedBlockIndexes, 1), true);
    if (action === "duplicate") applySelectionResult(duplicateSelectedBlocks(blocks, selectedBlockIndexes), true);
    if (action === "copy") writeSelectedBlocksToClipboard("copy");
    if (action === "cut") writeSelectedBlocksToClipboard("cut");
    if (action === "paste") pasteClipboardBlocks();
    if (action === "delete") applySelectionResult(deleteSelectedBlocks(blocks, selectedBlockIndexes), true);
    if (action === "clear") {
      selectedBlockIndexes.clear();
      selectionAnchorIndex = -1;
      render();
    }
    return;
  }
  const externalLink = target.closest<HTMLElement>("[data-external-link]");
  if (externalLink) {
    event.preventDefault();
    vscode.postMessage({ type: "openExternalLink", relativePath: externalLink.dataset.externalLink });
    return;
  }
  const localLink = target.closest<HTMLElement>("[data-markdown-link]");
  if (localLink) {
    event.preventDefault();
    const relativePath = localLink.dataset.markdownLink ?? "";
    if (event.altKey) {
      const owner = blockFromElement(localLink);
      if (owner) vscode.postMessage({ type: "peekCode", blockIndex: owner.index, relativePath });
    } else if (relativePath.startsWith("#")) {
      navigateToAnchor(relativePath);
    } else {
      vscode.postMessage({ type: "openLocalLink", relativePath });
    }
    return;
  }
  if (target.dataset.slideAction) {
    const lastSlide = Math.max(0, ...slideIndexes.filter((index) => index >= 0));
    if (target.dataset.slideAction === "previous") activeSlide = Math.max(0, activeSlide - 1);
    if (target.dataset.slideAction === "next") activeSlide = Math.min(lastSlide, activeSlide + 1);
    if (target.dataset.slideAction === "exit") slideMode = false;
    render();
    return;
  }
  if (target.dataset.viewAction === "present") {
    slideMode = !slideMode;
    activeSlide = 0;
    render();
    return;
  }
  if (target.dataset.export === "html" || target.dataset.export === "pdf") {
    void exportDocument(target.dataset.export);
    return;
  }
  if (target.dataset.viewAction === "focus") {
    focusMode = !focusMode;
    if (focusMode && focusAnchorIndex < 0) focusAnchorIndex = 0;
    render();
    return;
  }
  if (target.dataset.zoomAction) {
    if (target.dataset.zoomAction === "out") setZoom(activeZoom - 0.1);
    if (target.dataset.zoomAction === "in") setZoom(activeZoom + 0.1);
    if (target.dataset.zoomAction === "reset") setZoom(1);
    return;
  }
  if (target.dataset.searchAction) {
    if (target.dataset.searchAction === "open") openSearch();
    if (target.dataset.searchAction === "previous") moveSearch(-1);
    if (target.dataset.searchAction === "next") moveSearch(1);
    if (target.dataset.searchAction === "close") closeSearch();
    return;
  }
  if (target.dataset.format) {
    applyInlineFormat(target.dataset.format as "bold" | "italic" | "code");
    return;
  }
  if (target.dataset.hostAction) {
    const action = target.dataset.hostAction;
    if (action === "add") addBlock();
    else vscode.postMessage({ type: action });
    return;
  }
  const sessionMode = target.closest<HTMLElement>("[data-session-mode]");
  if (sessionMode?.dataset.sessionMode === "unsaved" || sessionMode?.dataset.sessionMode === "session") {
    vscode.postMessage({ type: "switchSessionDiffMode", mode: sessionMode.dataset.sessionMode });
    return;
  }
  if (target.closest<HTMLElement>("[data-session-action='reset']")) {
    vscode.postMessage({ type: "resetSessionBaseline" });
    return;
  }
  const owner = blockFromElement(target);
  if (!owner) return;
  const action = target.dataset.action;
  if (action === "select-block") {
    if (event.shiftKey && selectionAnchorIndex >= 0) {
      selectedBlockIndexes = selectBlockRange(selectedBlockIndexes, owner.index, blocks.length, selectionAnchorIndex);
    } else if (event.ctrlKey || event.metaKey) {
      if (selectedBlockIndexes.has(owner.index)) selectedBlockIndexes.delete(owner.index);
      else selectedBlockIndexes.add(owner.index);
      selectionAnchorIndex = owner.index;
    } else {
      selectedBlockIndexes = new Set([owner.index]);
      selectionAnchorIndex = owner.index;
    }
    render();
    requestAnimationFrame(() => app.querySelector<HTMLElement>(`.document-block[data-index="${owner.index}"] .block-select`)?.focus());
    return;
  }
  if (action === "close-code-peek") {
    codePeeks.delete(owner.index);
    render();
    return;
  }
  if (action === "convert-image") {
    const image = owner.block.text?.match(/!\[[^\]]*\]\(([^)]+)\)/);
    const relativePath = target.dataset.imagePath ?? image?.[1];
    if (!relativePath) return;
    target.setAttribute("disabled", "true");
    target.textContent = "Converting...";
    vscode.postMessage({ type: "convertImageToMermaid", blockIndex: owner.index, relativePath });
    return;
  }
  if (action === "accept-external") {
    externalChanges.delete(owner.index);
    render();
    return;
  }
  if (action === "undo-external") {
    const previous = externalChanges.get(owner.index);
    if (previous) blocks[owner.index] = previous;
    else blocks.splice(owner.index, 1);
    externalChanges.delete(owner.index);
    render();
    queueUpdate();
    return;
  }
  if (action === "revert-git") {
    vscode.postMessage({ type: "revertGitBlock", blockIndex: owner.index, revision });
    return;
  }
  if (action === "inspect-session-diff") {
    activeSessionDiffIndex = activeSessionDiffIndex === owner.index ? -1 : owner.index;
    render();
    return;
  }
  if (action === "close-session-diff") {
    activeSessionDiffIndex = -1;
    render();
    return;
  }
  if (action === "revert-session") {
    vscode.postMessage({ type: "revertSessionBlock", blockIndex: owner.index, revision });
    activeSessionDiffIndex = -1;
    return;
  }
  if (action === "toggle-section" && owner.block.type === "heading") {
    if (collapsedSections.has(owner.index)) collapsedSections.delete(owner.index);
    else collapsedSections.add(owner.index);
    render();
    return;
  }
  if (action === "auto-fit-mermaid" && owner.block.type === "code" && owner.block.language?.toLowerCase() === "mermaid") {
    owner.block.text = autoFitMermaid(owner.block.text ?? "");
    render();
    queueUpdate();
    return;
  }
  if (action === "focus-mermaid" && owner.block.type === "code" && owner.block.language?.toLowerCase() === "mermaid") {
    const preview = app.querySelectorAll<HTMLElement>(".document-block")[owner.index]?.querySelector<HTMLElement>("[data-mermaid-index]");
    if (preview) openMermaidViewer(preview, target);
    return;
  }
  if (action === "toggle-table-fit" && owner.block.type === "table") {
    const columnCount = Math.max(1, ...((owner.block.rows ?? []).map((row) => row.length)));
    const layout = tableLayout(owner.index, columnCount);
    saveTableLayout(owner.index, { ...layout, fit: !layout.fit }, columnCount);
    render();
    return;
  }
  if (action === "add-after") addBlock(owner.index);
  if (action === "delete") {
    blocks.splice(owner.index, 1);
    render();
    queueUpdate();
  }
  if (action === "up" && owner.index > 0) {
    [blocks[owner.index - 1], blocks[owner.index]] = [blocks[owner.index], blocks[owner.index - 1]];
    render();
    queueUpdate();
  }
  if (action === "down" && owner.index < blocks.length - 1) {
    [blocks[owner.index + 1], blocks[owner.index]] = [blocks[owner.index], blocks[owner.index + 1]];
    render();
    queueUpdate();
  }
  if (action === "add-row" && owner.block.type === "table") {
    const columns = owner.block.rows?.[0]?.length ?? 1;
    owner.block.rows?.push(Array.from({ length: columns }, () => ""));
    render();
    queueUpdate();
  }
  if (action === "remove-row" && owner.block.type === "table" && (owner.block.rows?.length ?? 0) > 2) {
    owner.block.rows?.pop();
    render();
    queueUpdate();
  }
  if (action === "add-column" && owner.block.type === "table") {
    owner.block.rows?.forEach((row) => row.push(""));
    owner.block.alignments?.push("none");
    resetTableLayout(owner.index, owner.block.rows?.[0]?.length ?? 1);
    render();
    queueUpdate();
  }
  if (action === "remove-column" && owner.block.type === "table" && (owner.block.rows?.[0]?.length ?? 0) > 1) {
    owner.block.rows?.forEach((row) => row.pop());
    owner.block.alignments?.pop();
    resetTableLayout(owner.index, owner.block.rows?.[0]?.length ?? 1);
    render();
    queueUpdate();
  }
});

app.addEventListener("pointerdown", (event) => {
  const target = event.target;
  if (!(target instanceof HTMLElement) || !target.matches("[data-column-resizer]")) return;
  const owner = blockFromElement(target);
  const table = target.closest<HTMLTableElement>("table");
  if (!owner || !table || owner.block.type !== "table") return;
  event.preventDefault();
  event.stopPropagation();
  const columnIndex = Number(target.dataset.columnResizer);
  const columnCount = Math.max(1, ...((owner.block.rows ?? []).map((row) => row.length)));
  const layout = tableLayout(owner.index, columnCount);
  const startX = event.clientX;
  const tableWidth = table.getBoundingClientRect().width;
  let resizedWidths = [...layout.columnWidths];
  target.classList.add("is-dragging");
  const onMove = (moveEvent: PointerEvent) => {
    resizedWidths = resizeColumnPair(layout.columnWidths, columnIndex, ((moveEvent.clientX - startX) / tableWidth) * 100);
    table.querySelectorAll<HTMLElement>("col").forEach((column, index) => {
      column.style.width = `${resizedWidths[index]}%`;
    });
  };
  const finishResize = (persist: boolean) => {
    target.classList.remove("is-dragging");
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", completeResize);
    window.removeEventListener("pointercancel", abortResize);
    cancelTableResize = undefined;
    if (persist) saveTableLayout(owner.index, { ...layout, columnWidths: resizedWidths }, columnCount);
  };
  const completeResize = () => finishResize(true);
  const abortResize = () => finishResize(false);
  cancelTableResize = abortResize;
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", completeResize, { once: true });
  window.addEventListener("pointercancel", abortResize, { once: true });
});

app.addEventListener("dblclick", (event) => {
  const target = event.target;
  if (!(target instanceof HTMLElement) || !target.matches("[data-column-resizer]")) return;
  const owner = blockFromElement(target);
  if (!owner || owner.block.type !== "table") return;
  event.preventDefault();
  resetTableLayout(owner.index, Math.max(1, ...((owner.block.rows ?? []).map((row) => row.length))));
  render();
});

app.addEventListener("wheel", (event) => {
  if (!event.ctrlKey && !event.metaKey) return;
  event.preventDefault();
  setZoom(activeZoom + (event.deltaY < 0 ? 0.05 : -0.05));
}, { passive: false });

mermaidViewerElement.addEventListener("click", (event) => {
  const target = event.target instanceof Element
    ? event.target.closest<HTMLElement>("[data-mermaid-viewer-action]")
    : null;
  const action = target?.dataset.mermaidViewerAction;
  if (!action) return;
  if (action === "close") closeMermaidViewer();
  if (action === "fit") fitMermaidViewer();
  if (action === "zoom-out") zoomMermaidViewer(1 / 1.2);
  if (action === "zoom-in") zoomMermaidViewer(1.2);
  if (action === "copy-png") void copyMermaidViewerPng();
  if (action === "save-png") void saveMermaidViewerPng();
  if (action === "save-svg") saveMermaidViewerSvg();
});

mermaidViewerElement.addEventListener("close", () => {
  document.body.classList.remove("mermaid-viewer-open");
  mermaidViewerBlockIndex = -1;
  mermaidViewerDragging = false;
  mermaidViewerCanvas()?.replaceChildren();
  mermaidViewerReturnTarget?.focus();
  mermaidViewerReturnTarget = undefined;
});

document.addEventListener("keydown", (event) => {
  if (!mermaidViewerElement.open || event.key !== "Escape") return;
  event.preventDefault();
  closeMermaidViewer();
}, true);

mermaidViewerElement.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    event.preventDefault();
    closeMermaidViewer();
  } else if (event.key === "+" || event.key === "=") {
    event.preventDefault();
    zoomMermaidViewer(1.2);
  } else if (event.key === "-") {
    event.preventDefault();
    zoomMermaidViewer(1 / 1.2);
  } else if (event.key === "0") {
    event.preventDefault();
    fitMermaidViewer();
  } else if (event.key === "ArrowLeft") {
    event.preventDefault();
    mermaidViewerPanX += 32;
    updateMermaidViewerTransform();
  } else if (event.key === "ArrowRight") {
    event.preventDefault();
    mermaidViewerPanX -= 32;
    updateMermaidViewerTransform();
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    mermaidViewerPanY += 32;
    updateMermaidViewerTransform();
  } else if (event.key === "ArrowDown") {
    event.preventDefault();
    mermaidViewerPanY -= 32;
    updateMermaidViewerTransform();
  }
});

const mermaidViewerStageElement = mermaidViewerStage();
mermaidViewerStageElement?.addEventListener("wheel", (event) => {
  event.preventDefault();
  zoomMermaidViewer(event.deltaY < 0 ? 1.12 : 1 / 1.12);
}, { passive: false });
mermaidViewerStageElement?.addEventListener("dblclick", (event) => {
  event.preventDefault();
  fitMermaidViewer();
});
mermaidViewerStageElement?.addEventListener("pointerdown", (event) => {
  if (event.button !== 0) return;
  mermaidViewerDragging = true;
  mermaidViewerLastX = event.clientX;
  mermaidViewerLastY = event.clientY;
  mermaidViewerStageElement.setPointerCapture(event.pointerId);
  mermaidViewerStageElement.classList.add("is-dragging");
});
mermaidViewerStageElement?.addEventListener("pointermove", (event) => {
  if (!mermaidViewerDragging) return;
  mermaidViewerPanX += event.clientX - mermaidViewerLastX;
  mermaidViewerPanY += event.clientY - mermaidViewerLastY;
  mermaidViewerLastX = event.clientX;
  mermaidViewerLastY = event.clientY;
  updateMermaidViewerTransform();
});
const stopMermaidViewerDrag = (): void => {
  mermaidViewerDragging = false;
  mermaidViewerStageElement?.classList.remove("is-dragging");
};
mermaidViewerStageElement?.addEventListener("pointerup", stopMermaidViewerDrag);
mermaidViewerStageElement?.addEventListener("pointercancel", stopMermaidViewerDrag);

app.addEventListener("dragstart", (event) => {
  const owner = event.target instanceof HTMLElement ? blockFromElement(event.target) : undefined;
  dragIndex = owner?.index;
  if (dragIndex !== undefined) owner?.block && event.dataTransfer?.setData("text/plain", String(dragIndex));
});

app.addEventListener("dragover", (event) => {
  event.preventDefault();
});

app.addEventListener("drop", (event) => {
  event.preventDefault();
  const target = event.target instanceof HTMLElement ? blockFromElement(event.target) : undefined;
  if (!target || dragIndex === undefined || target.index === dragIndex) return;
  const [moved] = blocks.splice(dragIndex, 1);
  blocks.splice(target.index, 0, moved);
  dragIndex = undefined;
  render();
  queueUpdate();
});

window.addEventListener("message", (event) => {
  const message = event.data as FastmdIncomingMessage;
  if (message.type === "clipboardWriteResult" && message.requestId) {
    const request = pendingClipboardWrites.get(message.requestId);
    pendingClipboardWrites.delete(message.requestId);
    if (!request) return;
    if (!message.success) {
      showClipboardNotice(message.detail ?? "Clipboard operation failed");
      return;
    }
    void (async () => {
      let richCopy = false;
      if (message.markdown && request.editGeneration === editGeneration
        && sameSelection(request.indexes, [...normalizeBlockSelection(selectedBlockIndexes, blocks.length)])) {
        try {
          richCopy = await writeRichClipboard(message.markdown, request.indexes, request.editGeneration);
        } catch {
          richCopy = false;
        }
      }
      if (request.action === "cut"
        && request.editGeneration === editGeneration
        && sameSelection(request.indexes, [...normalizeBlockSelection(selectedBlockIndexes, blocks.length)])) {
        applySelectionResult(deleteSelectedBlocks(blocks, selectedBlockIndexes), true);
        showClipboardNotice(`Cut ${request.indexes.length} ${request.indexes.length === 1 ? "block" : "blocks"}${richCopy ? " with formatting" : ""}`);
      } else if (request.action === "cut") {
        showClipboardNotice("Copied; selection changed before cut");
      } else {
        showClipboardNotice(`Copied ${request.indexes.length} ${request.indexes.length === 1 ? "block" : "blocks"}${richCopy ? " with formatting" : " as Markdown"}`);
      }
    })();
    return;
  }
  if (message.type === "clipboardBlocksParsed" && message.requestId) {
    const request = pendingClipboardPastes.get(message.requestId);
    pendingClipboardPastes.delete(message.requestId);
    if (!request) return;
    if (request.editGeneration !== editGeneration || !Array.isArray(message.blocks) || message.blocks.length === 0) {
      showClipboardNotice(request.editGeneration !== editGeneration ? "Paste cancelled because the document changed" : "Clipboard contains no Markdown blocks");
      return;
    }
    const result = insertBlocksAfter(blocks, message.blocks, request.blockIndex);
    if (result.blocks.length === blocks.length) {
      showClipboardNotice("Front matter cannot be pasted there");
      return;
    }
    applySelectionResult(result, true);
    showClipboardNotice(`Pasted ${result.selection.size} ${result.selection.size === 1 ? "block" : "blocks"}`);
    return;
  }
  if (message.type === "clipboardBlocksParseFailed" && message.requestId) {
    pendingClipboardPastes.delete(message.requestId);
    showClipboardNotice(message.detail ?? "Clipboard paste failed");
    return;
  }
  if (message.type === "exportAssetsReady" && message.requestId) {
    const request = pendingExportAssets.get(message.requestId);
    if (!request) return;
    window.clearTimeout(request.timer);
    pendingExportAssets.delete(message.requestId);
    request.resolve({ assets: message.assets ?? {}, styles: message.styles ?? "" });
    return;
  }
  if (message.type === "exportAssetsFailed" && message.requestId) {
    const request = pendingExportAssets.get(message.requestId);
    if (!request) return;
    window.clearTimeout(request.timer);
    pendingExportAssets.delete(message.requestId);
    request.reject(new Error(message.detail ?? "Export preparation failed."));
    return;
  }
  if (message.type === "exportFailed") {
    showClipboardNotice(message.detail ?? "Export failed.");
    return;
  }
  if (message.type === "imagePasteFailed") {
    showClipboardNotice(message.detail ?? "Could not paste the image.");
    return;
  }
  if (message.type === "exportPdfFallback") {
    document.body.classList.add("fastmd-print-fallback");
    window.print();
    window.setTimeout(() => document.body.classList.remove("fastmd-print-fallback"), 0);
    return;
  }
  if (message.type === "mermaidPngSaveResult") {
    setMermaidViewerStatus(message.result === "saved" ? "Saved PNG" : message.result === "cancelled" ? "" : "Could not save PNG");
    return;
  }
  if (message.type === "mermaidSvgSaveResult") {
    const button = mermaidViewerElement.querySelector<HTMLButtonElement>("[data-mermaid-viewer-action='save-svg']");
    if (button) {
      button.disabled = false;
      button.textContent = "Save SVG";
    }
    setMermaidViewerStatus(message.cancelled ? "" : (message.saved ? "Saved SVG" : (message.detail ?? "Could not save SVG")));
    return;
  }
  if (message.type === "imageSaved" && message.relativePath) {
    if (message.canConvertMermaid) convertibleImagePaths.add(message.relativePath);
    blocks.splice((message.blockIndex ?? blocks.length - 1) + 1, 0, { type: "paragraph", text: `![image](${message.relativePath})` });
    render();
    queueUpdate();
    return;
  }
  if (message.type === "mermaidConverted" && Number.isInteger(message.blockIndex) && message.mermaidCode) {
    blocks[message.blockIndex!] = { type: "code", language: "mermaid", text: message.mermaidCode };
    render();
    queueUpdate();
    return;
  }
  if (message.type === "mermaidConvertFailed") {
    const button = app.querySelectorAll<HTMLElement>(".document-block")[message.blockIndex ?? -1]?.querySelector<HTMLButtonElement>("[data-action='convert-image']");
    if (button) {
      button.disabled = false;
      button.textContent = "Convert to Mermaid";
      button.title = message.detail ?? "Mermaid conversion failed.";
    }
    return;
  }
  if (message.type === "codePeekResult" && Number.isInteger(message.blockIndex) && message.filePath && message.code !== undefined) {
    codePeeks.set(message.blockIndex!, {
      filePath: message.filePath,
      startLine: message.startLine ?? 1,
      endLine: message.endLine ?? message.startLine ?? 1,
      code: message.code,
      diagnosticCount: message.diagnosticCount ?? 0,
    });
    render();
    return;
  }
  if (message.type === "imageResolved" && message.relativePath && message.webviewUri) {
    for (const image of app.querySelectorAll<HTMLImageElement>("[data-markdown-image]")) {
      if (image.dataset.imageSrc === message.relativePath) image.src = message.webviewUri;
    }
    return;
  }
  if (message.type === "benchmarkEdit") {
    const blockElement = app.querySelectorAll<HTMLElement>(".document-block")[message.blockIndex ?? -1];
    const target = blockElement?.querySelector<HTMLElement>("[data-block-input='inline']");
    if (!target) return;
    target.textContent = message.text ?? "";
    target.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText" }));
    return;
  }
  if (message.type === "sessionDiffUpdated") {
    revision = message.revision ?? revision;
    if (Array.isArray(message.blocks)) blocks = message.blocks;
    sessionDiffMode = message.mode ?? sessionDiffMode;
    sessionDiffs = new Map((message.sessionDiffs ?? message.diffs ?? []).map((diff) => [diff.blockIndex, diff]));
    hasAutoSave = Boolean(message.hasAutoSave);
    if (!sessionDiffs.has(activeSessionDiffIndex)) activeSessionDiffIndex = -1;
    render();
    return;
  }
  if (message.type === "coreError" || message.type === "updateError") {
    app.innerHTML = `<div class="fatal-error"><strong>Fastmd could not update the document.</strong><p>${escapeHtml(message.detail ?? "Unknown error")}</p></div>`;
    return;
  }
  if (message.type === "initialize" || message.type === "documentChanged" || message.type === "documentReloaded" || message.type === "gitReverted") {
    if (message.type === "documentChanged" || message.type === "documentReloaded") {
      const hasPendingEdits = Boolean(message.preserveConflict)
        || updateTimer !== undefined
        || editGeneration > lastAppliedEditGeneration
        || hasTransientDraft();
      if (hasPendingEdits) {
        if (updateTimer !== undefined) window.clearTimeout(updateTimer);
        updateTimer = undefined;
        pendingExternalDocument = message;
        revision = message.revision ?? revision;
        render();
        return;
      }
      cancelTableResize?.();
      dragIndex = undefined;
      collapsedSections.clear();
      selectedBlockIndexes.clear();
      selectionAnchorIndex = -1;
      focusAnchorIndex = -1;
      codePeeks.clear();
    }
    lastAppliedEditGeneration = editGeneration;
    blocks = Array.isArray(message.blocks) ? message.blocks : [];
    revision = message.revision ?? 0;
    savedZoom = normalizeZoom(message.zoom ?? 1) ?? 1;
    tableLayouts = message.tableLayouts && typeof message.tableLayouts === "object" ? message.tableLayouts : {};
    gitHunks = Array.isArray(message.gitHunks) ? message.gitHunks : [];
    externalChanges = new Map((message.externalChanges ?? []).map((change) => [change.index, change.previousBlock as Block | undefined]));
    const started = performance.now();
    render();
    vscode.postMessage({ type: "rendered", renderMilliseconds: performance.now() - started });
    return;
  }
  if (message.type === "revisionRejected") {
    revision = message.revision ?? revision;
    if (!message.deferred) vscode.postMessage({ type: "ready" });
    return;
  }
  if (message.type === "applied") {
    revision = message.revision ?? revision;
    gitHunks = Array.isArray(message.gitHunks) ? message.gitHunks : gitHunks;
    if (message.editGeneration !== editGeneration) {
      if (updateTimer === undefined) scheduleUpdate();
      return;
    }
    lastAppliedEditGeneration = editGeneration;
    if (Array.isArray(message.blocks) && !hasTransientDraft()) blocks = message.blocks;
    externalChanges.clear();
    codePeeks.clear();
    if (!message.patched) render();
    const state = app.querySelector<HTMLElement>("#save-state");
    if (state) {
      const draft = hasTransientDraft();
      state.textContent = draft ? "Draft" : "Synced";
      state.classList.toggle("pending", draft);
    }
  }
});

const bootstrap = globalThis as FastmdBootstrap;
const initialState = bootstrap.__FASTMD_INITIAL_STATE__;
const initialError = bootstrap.__FASTMD_INITIAL_ERROR__;
if (initialError) {
  app.innerHTML = `<div class="fatal-error"><strong>Fastmd could not open the document.</strong><p>${escapeHtml(initialError)}</p></div>`;
} else if (initialState) {
  blocks = Array.isArray(initialState.blocks) ? initialState.blocks : [];
  revision = initialState.revision ?? 0;
  savedZoom = normalizeZoom(initialState.zoom) ?? 1;
  tableLayouts = initialState.tableLayouts ?? {};
  gitHunks = initialState.gitHunks ?? [];
  sessionDiffs = new Map((initialState.sessionDiffs ?? []).map((diff) => [diff.blockIndex, diff]));
  sessionDiffMode = initialState.sessionDiffMode ?? "unsaved";
  hasAutoSave = Boolean(initialState.hasAutoSave);
  const started = performance.now();
  render();
  vscode.postMessage({ type: "rendered", renderMilliseconds: performance.now() - started });
} else {
  app.innerHTML = `<div class="boot-state"><span class="brand-mark">F</span><span>Starting Fastmd...</span></div>`;
  vscode.postMessage({ type: "ready" });
}
