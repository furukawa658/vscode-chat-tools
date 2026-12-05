export interface TableClipboardData {
  headers: string[];
  rows: string[][];
}

const SUPPORTED_IMAGE_EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
};

function normalizeCells(cells: string[]): string[] {
  return cells.map((cell) => cell.trim().replace(/\s+/g, " "));
}

export function parseTsvTable(value: string): TableClipboardData | undefined {
  const lines = value.replace(/\r\n/g, "\n").split("\n").filter((line) => line.trim().length > 0);
  if (lines.length < 2 || !lines.every((line) => line.includes("\t"))) return undefined;
  const matrix = lines.map((line) => normalizeCells(line.split("\t")));
  const columnCount = matrix[0].length;
  if (columnCount < 2 || matrix.some((row) => row.length !== columnCount)) return undefined;
  return { headers: matrix[0], rows: matrix.slice(1) };
}

export function normalizeHtmlTable(matrix: string[][]): TableClipboardData | undefined {
  const rows = matrix.map(normalizeCells).filter((row) => row.length > 0);
  const columnCount = Math.max(0, ...rows.map((row) => row.length));
  if (rows.length < 2 || columnCount < 2) return undefined;
  return {
    headers: Array.from({ length: columnCount }, (_, index) => rows[0][index] ?? ""),
    rows: rows.slice(1).map((row) => Array.from({ length: columnCount }, (_, index) => row[index] ?? "")),
  };
}

export function supportedImageExtension(mimeType: string): string | undefined {
  return SUPPORTED_IMAGE_EXTENSIONS[mimeType.toLowerCase()];
}

export function matchesImageSignature(mimeType: string, bytes: readonly number[]): boolean {
  if (bytes.length === 0) return false;
  switch (mimeType.toLowerCase()) {
    case "image/png": return bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
    case "image/jpeg": return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    case "image/gif": return bytes.length >= 6 && String.fromCharCode(...bytes.slice(0, 6)).match(/^GIF8[79]a$/) !== null;
    case "image/webp": return bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
    default: return false;
  }
}
