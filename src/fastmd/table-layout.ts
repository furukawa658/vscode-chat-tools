export interface TableLayoutState {
  fit: boolean;
  columnWidths: number[];
}

const MIN_COLUMN_WIDTH = 5;

export function equalColumnWidths(columnCount: number): number[] {
  if (columnCount <= 0) return [];
  const width = Math.round((100 / columnCount) * 100) / 100;
  const widths = Array.from({ length: columnCount }, () => width);
  widths[widths.length - 1] = Math.round((100 - width * (columnCount - 1)) * 100) / 100;
  return widths;
}

export function normalizeTableLayout(value: unknown, columnCount: number): TableLayoutState {
  const fallback: TableLayoutState = { fit: true, columnWidths: equalColumnWidths(columnCount) };
  if (!value || typeof value !== "object") return fallback;
  const candidate = value as Partial<TableLayoutState>;
  if (!Array.isArray(candidate.columnWidths) || candidate.columnWidths.length !== columnCount) return fallback;
  const widths = candidate.columnWidths.map(Number);
  if (widths.some((width) => !Number.isFinite(width) || width < MIN_COLUMN_WIDTH)) return fallback;
  const total = widths.reduce((sum, width) => sum + width, 0);
  if (Math.abs(total - 100) > 0.1) return fallback;
  return { fit: candidate.fit !== false, columnWidths: widths };
}

export function resizeColumnPair(widths: number[], columnIndex: number, delta: number): number[] {
  if (columnIndex < 0 || columnIndex >= widths.length - 1 || !Number.isFinite(delta)) return [...widths];
  const result = [...widths];
  const pairWidth = result[columnIndex] + result[columnIndex + 1];
  const nextLeft = Math.max(MIN_COLUMN_WIDTH, Math.min(pairWidth - MIN_COLUMN_WIDTH, result[columnIndex] + delta));
  result[columnIndex] = Math.round(nextLeft * 100) / 100;
  result[columnIndex + 1] = Math.round((pairWidth - nextLeft) * 100) / 100;
  return result;
}
