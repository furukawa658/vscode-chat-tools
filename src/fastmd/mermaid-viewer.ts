export const MERMAID_VIEWER_MIN_SCALE = 0.1;
export const MERMAID_VIEWER_MAX_SCALE = 8;

export function clampMermaidViewerScale(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(MERMAID_VIEWER_MAX_SCALE, Math.max(MERMAID_VIEWER_MIN_SCALE, value));
}

export function fitMermaidViewerScale(
  viewportWidth: number,
  viewportHeight: number,
  contentWidth: number,
  contentHeight: number,
  padding = 64,
): number {
  const width = viewportWidth - padding;
  const height = viewportHeight - padding;
  if (width <= 0 || height <= 0 || contentWidth <= 0 || contentHeight <= 0
    || ![width, height, contentWidth, contentHeight].every(Number.isFinite)) return 1;
  return clampMermaidViewerScale(Math.min(width / contentWidth, height / contentHeight));
}
