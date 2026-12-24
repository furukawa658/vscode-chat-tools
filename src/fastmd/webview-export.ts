export interface ExportSnapshotOptions {
  title: string;
  rootStyle: string;
  styles: string;
  slideIndexes: readonly number[];
  slideMode: boolean;
  imageAssets: Record<string, string>;
  includeViewerScript: boolean;
  activeSlide?: number;
}

const EXPORT_CSS = `
@page { size: A4 portrait; margin: 15mm 14mm; }
@page fastmd-slide-page { size: 297mm 167mm; margin: 0; }
@media print {
  html, body { width: 100% !important; height: auto !important; margin: 0 !important; padding: 0 !important; background: var(--fastmd-background) !important; color: var(--fastmd-foreground) !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .fastmd-export-document { width: 100% !important; min-height: 0 !important; margin: 0 !important; padding: 0 !important; transform: none !important; zoom: 1 !important; }
  .document-block { content-visibility: visible !important; contain: none !important; border: 0 !important; padding: 3px 0 !important; background: transparent !important; box-shadow: none !important; }
  h1, h2, h3, h4, h5, h6 { break-after: avoid; page-break-after: avoid; }
  pre, blockquote, table, .mermaid-preview, img { break-inside: avoid; page-break-inside: avoid; }
  p, li { orphans: 3; widows: 3; }
  table { width: 100% !important; table-layout: auto !important; }
  thead { display: table-header-group; }
  .mermaid-preview svg, img { max-width: 100% !important; height: auto !important; }
  body.fastmd-slide-mode { page: fastmd-slide-page; }
  body.fastmd-slide-mode .fastmd-export-slide { box-sizing: border-box; width: 297mm; height: 167mm; padding: 14mm 18mm; overflow: hidden; break-after: page; page-break-after: always; }
  body.fastmd-slide-mode .fastmd-export-slide:last-child { break-after: auto; page-break-after: auto; }
}
@media screen {
  body { margin: 0; padding: 24px; background: var(--fastmd-background); color: var(--fastmd-foreground); }
  .fastmd-export-document { width: min(960px, calc(100% - 32px)); min-height: auto; margin: 0 auto; padding: 32px; }
  body.fastmd-slide-mode { padding: 0; overflow: hidden; }
  body.fastmd-slide-mode .fastmd-export-document { width: 100%; max-width: none; padding: 0; }
  body.fastmd-slide-mode .fastmd-export-slide { display: none; box-sizing: border-box; width: 100vw; height: 100vh; padding: 7vh 8vw; overflow: auto; }
  body.fastmd-slide-mode .fastmd-export-slide.is-active { display: block; }
}
.fastmd-export-code { margin: 8px 0; overflow-wrap: anywhere; white-space: pre-wrap; word-break: break-word; }
.document-block .editable, .document-block .editable-list { cursor: auto; }
`;

const SLIDE_VIEWER_SCRIPT = `<script>
(() => {
  const slides = Array.from(document.querySelectorAll('.fastmd-export-slide'));
  if (!slides.length) return;
  let index = 0;
  const show = (next) => {
    index = Math.max(0, Math.min(slides.length - 1, next));
    slides.forEach((slide, slideIndex) => slide.classList.toggle('is-active', slideIndex === index));
  };
  document.addEventListener('keydown', (event) => {
    if (['ArrowRight', 'PageDown', ' '].includes(event.key)) {
      event.preventDefault();
      show(index + 1);
    }
    if (['ArrowLeft', 'PageUp'].includes(event.key)) {
      event.preventDefault();
      show(index - 1);
    }
  });
  show(0);
})();
</script>`;

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

export function buildClipboardHtml(blockHtml: readonly string[], rootStyle: string): string {
  return `<div data-fastmd-clipboard="true" style="${escapeHtml(rootStyle)};color:#1f2328;font-family:ui-sans-serif,sans-serif;line-height:1.4">
<style>
.fastmd-copy-block { margin: 0 0 8px; }
.fastmd-copy-block h1, .fastmd-copy-block h2, .fastmd-copy-block h3 { margin: 0 0 6px; }
.fastmd-copy-block table { width: 100%; border-collapse: collapse; }
.fastmd-copy-block th, .fastmd-copy-block td { border: 1px solid #d0d7de; padding: 5px 8px; }
.fastmd-copy-block pre, .fastmd-copy-block blockquote { background: #f6f8fa; padding: 8px 10px; }
.fastmd-copy-block img, .fastmd-copy-block svg { max-width: 100%; height: auto; }
</style>
${blockHtml.map((html) => `<section class="fastmd-copy-block">${html}</section>`).join("\n")}
</div>`;
}

export function buildSelectionClipboardHtml(
  root: HTMLElement,
  indexes: readonly number[],
  rootStyle: string,
  imageAssets: Record<string, string>,
): string {
  const selection = document.createElement("div");
  for (const index of indexes) {
    const block = root.querySelector<HTMLElement>(`.document-block[data-index="${index}"]`);
    if (block) selection.append(block.cloneNode(true));
  }
  prepareCodeBlocks(selection);
  removeEditingUi(selection);
  const missingImages = inlineImages(selection, imageAssets);
  if (missingImages > 0) {
    throw new Error(`Fastmd could not copy ${missingImages} local ${missingImages === 1 ? "image" : "images"} with formatting.`);
  }
  const blockHtml = [...selection.querySelectorAll<HTMLElement>(".document-block .block-body")]
    .map((body) => body.innerHTML);
  return buildClipboardHtml(blockHtml, rootStyle);
}

function prepareCodeBlocks(root: HTMLElement): void {
  for (const shell of root.querySelectorAll<HTMLElement>(".code-shell")) {
    const input = shell.querySelector<HTMLTextAreaElement>(".code-input");
    if (!input) continue;
    if (shell.querySelector(".mermaid-preview")) {
      shell.querySelector<HTMLElement>(".code-header")?.remove();
      input.remove();
      continue;
    }
    const pre = document.createElement("pre");
    pre.className = "fastmd-export-code";
    const code = document.createElement("code");
    code.textContent = input.value;
    pre.append(code);
    shell.querySelector<HTMLElement>(".code-header")?.remove();
    input.replaceWith(pre);
  }
}

function removeEditingUi(root: HTMLElement): void {
  root.querySelectorAll<HTMLElement>([
    ".editor-toolbar",
    ".selection-bar",
    ".slide-hud",
    ".outline-minimap",
    ".sync-conflict-bar",
    ".block-select",
    ".add-inline",
    ".table-actions",
    ".alignment-row",
    ".mermaid-actions",
    ".git-gutter",
    ".session-gutter",
    ".session-diff-popover",
    ".external-review-bar",
    ".code-peek",
    ".image-convert",
    ".preview-label",
  ].join(",")).forEach((element) => element.remove());

  for (const element of root.querySelectorAll<HTMLElement>("[contenteditable], [tabindex]")) {
    element.removeAttribute("contenteditable");
    element.removeAttribute("tabindex");
    element.removeAttribute("spellcheck");
  }
  for (const block of root.querySelectorAll<HTMLElement>(".document-block")) {
    block.classList.remove("is-selected", "is-outside-focus", "has-active-overlay");
    block.removeAttribute("hidden");
  }
  root.querySelectorAll<HTMLElement>(".front-matter").forEach((element) =>
    element.closest<HTMLElement>(".document-block")?.remove());
}

function inlineImages(root: HTMLElement, assets: Record<string, string>): number {
  let missingCount = 0;
  for (const image of root.querySelectorAll<HTMLImageElement>("img[data-image-src]")) {
    const relativePath = image.dataset.imageSrc ?? "";
    const dataUrl = assets[relativePath];
    if (dataUrl) {
      image.src = dataUrl;
    } else if (/^https?:\/\//i.test(relativePath)) {
      image.src = relativePath;
    } else {
      missingCount += 1;
      image.remove();
    }
  }
  return missingCount;
}

export function resolveActiveSlideIndex(slideIndexes: readonly number[], activeSlide: number): number {
  const availableSlides = new Set(slideIndexes.filter((index) => Number.isInteger(index) && index >= 0));
  if (availableSlides.size === 0) return 0;
  return availableSlides.has(activeSlide) ? activeSlide : Math.min(...availableSlides);
}

function groupSlides(root: HTMLElement, slideIndexes: readonly number[], activeSlide: number): void {
  const slides = document.createElement("div");
  slides.className = "fastmd-export-slides";
  const resolvedActiveSlide = resolveActiveSlideIndex(slideIndexes, activeSlide);
  for (const block of Array.from(root.querySelectorAll<HTMLElement>(".document-block"))) {
    const blockIndex = Number(block.dataset.index);
    const slideIndex = slideIndexes[blockIndex];
    if (!Number.isInteger(slideIndex) || slideIndex < 0) continue;
    let slide = slides.querySelector<HTMLElement>(`[data-export-slide="${slideIndex}"]`);
    if (!slide) {
      slide = document.createElement("section");
      slide.className = `fastmd-export-slide${slideIndex === resolvedActiveSlide ? " is-active" : ""}`;
      slide.dataset.exportSlide = String(slideIndex);
      slides.append(slide);
    }
    slide.append(block);
  }
  if (!slides.querySelector(".is-active") && slides.firstElementChild) {
    slides.firstElementChild.classList.add("is-active");
  }
  root.replaceChildren(slides);
}

export function buildExportSnapshot(root: HTMLElement, options: ExportSnapshotOptions): string {
  const clone = root.cloneNode(true) as HTMLElement;
  clone.className = `document-canvas fastmd-export-document${options.slideMode ? " fastmd-export-slides-root" : ""}`;
  prepareCodeBlocks(clone);
  removeEditingUi(clone);
  const missingImages = inlineImages(clone, options.imageAssets);
  if (missingImages > 0) {
    throw new Error(`Fastmd could not embed ${missingImages} local ${missingImages === 1 ? "image" : "images"}.`);
  }
  if (options.slideMode) groupSlides(clone, options.slideIndexes, options.activeSlide ?? 0);

  const bodyClass = options.slideMode ? "fastmd-slide-mode" : "";
  const viewerScript = options.includeViewerScript && options.slideMode ? SLIDE_VIEWER_SCRIPT : "";
  return `<!doctype html>
<html lang="ja" style="${escapeHtml(options.rootStyle)}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(options.title)}</title>
  <style>${options.styles}\n${EXPORT_CSS}</style>
</head>
<body class="${bodyClass}">
  ${clone.outerHTML}
  ${viewerScript}
</body>
</html>`;
}

export function serializeSvg(svg: SVGSVGElement): string {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.querySelectorAll("script, foreignObject").forEach((element) => element.remove());
  for (const element of clone.querySelectorAll("*")) {
    for (const attribute of Array.from(element.attributes)) {
      const name = attribute.name.toLowerCase();
      const value = attribute.value.trim();
      if (name.startsWith("on") || ((name === "href" || name === "xlink:href") && value && !value.startsWith("#"))) {
        element.removeAttribute(attribute.name);
      }
    }
  }
  if (!clone.getAttribute("xmlns")) clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  const bounds = svg.getBoundingClientRect();
  if (!clone.getAttribute("width") && bounds.width > 0) clone.setAttribute("width", String(Math.ceil(bounds.width)));
  if (!clone.getAttribute("height") && bounds.height > 0) clone.setAttribute("height", String(Math.ceil(bounds.height)));
  return new XMLSerializer().serializeToString(clone);
}

export async function svgToPngBlob(svg: SVGSVGElement, requestedScale = 2): Promise<Blob> {
  const bounds = svg.getBoundingClientRect();
  const width = Math.max(1, Math.ceil(bounds.width));
  const height = Math.max(1, Math.ceil(bounds.height));
  const scale = Math.min(requestedScale, 8192 / width, 8192 / height);
  const blob = new Blob([serializeSvg(svg)], { type: "image/svg+xml;charset=utf-8" });
  const objectUrl = URL.createObjectURL(blob);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const candidate = new Image();
      candidate.onload = () => resolve(candidate);
      candidate.onerror = () => reject(new Error("The Mermaid SVG could not be rendered as an image."));
      candidate.src = objectUrl;
    });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.floor(width * scale));
    canvas.height = Math.max(1, Math.floor(height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas 2D is unavailable.");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.scale(scale, scale);
    context.drawImage(image, 0, 0, width, height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((png) => png ? resolve(png) : reject(new Error("PNG conversion failed.")), "image/png"));
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
