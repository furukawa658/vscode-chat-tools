export type MermaidTheme = "base" | "dark" | "default" | "forest" | "neutral" | "neo" | "neo-dark" | "null" | "redux" | "redux-color" | "redux-dark" | "redux-dark-color";

export interface DocumentSettings {
  backgroundColor: string;
  foregroundColor: string;
  lineHeight: number;
  zoom?: number;
  mermaidTheme?: MermaidTheme;
  mermaidThemeVariables: Record<string, string>;
}

const DEFAULT_SETTINGS: DocumentSettings = {
  backgroundColor: "#ffffff",
  foregroundColor: "#1f2328",
  lineHeight: 1.4,
  mermaidThemeVariables: {},
};

const CSS_COLOR_PATTERN = /^(?:#[0-9a-f]{3,8}|[a-z]+|(?:rgb|hsl)a?\([0-9.,%+\-\/\sdeg]+\))$/i;
const MERMAID_THEMES = new Set<MermaidTheme>(["base", "dark", "default", "forest", "neutral", "neo", "neo-dark", "null", "redux", "redux-color", "redux-dark", "redux-dark-color"]);

function cleanValue(value: string): string {
  return value
    .replace(/\s+#.*$/, "")
    .trim()
    .replace(/^(["'])(.*)\1$/, "$2");
}

function parseLineHeight(value: string): number | undefined {
  const parsed = Number(cleanValue(value));
  return Number.isFinite(parsed) && parsed >= 1 && parsed <= 2.5 ? parsed : undefined;
}

export function normalizeZoom(value: number): number | undefined {
  return Number.isFinite(value) && value >= 0.5 && value <= 2.5
    ? Math.round(value * 100) / 100
    : undefined;
}

function parseZoom(value: string): number | undefined {
  return normalizeZoom(Number(cleanValue(value)));
}

function parseColor(value: string): string | undefined {
  const parsed = cleanValue(value);
  return CSS_COLOR_PATTERN.test(parsed) ? parsed : undefined;
}

function parseHexColor(value: string): [number, number, number] | undefined {
  const match = value.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!match) return undefined;
  const expanded = match[1].length === 3
    ? [...match[1]].map((character) => character + character).join("")
    : match[1];
  return [
    Number.parseInt(expanded.slice(0, 2), 16),
    Number.parseInt(expanded.slice(2, 4), 16),
    Number.parseInt(expanded.slice(4, 6), 16),
  ];
}

function mixDocumentColors(background: string, foreground: string, foregroundRatio: number): string {
  const from = parseHexColor(background);
  const to = parseHexColor(foreground);
  if (!from || !to) return foregroundRatio >= 0.3 ? foreground : background;
  return `#${from.map((channel, index) => Math.round(channel * (1 - foregroundRatio) + to[index] * foregroundRatio)
    .toString(16)
    .padStart(2, "0")).join("")}`;
}

function relativeLuminance(color: string): number | undefined {
  const channels = parseHexColor(color);
  if (!channels) return undefined;
  const linear = channels.map((channel) => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
}

function contrastRatio(first: string, second: string): number | undefined {
  const firstLuminance = relativeLuminance(first);
  const secondLuminance = relativeLuminance(second);
  if (firstLuminance === undefined || secondLuminance === undefined) return undefined;
  const lighter = Math.max(firstLuminance, secondLuminance);
  const darker = Math.min(firstLuminance, secondLuminance);
  return (lighter + 0.05) / (darker + 0.05);
}

function readableTextColor(fill: string, foreground: string, fallback?: string): string {
  const foregroundContrast = contrastRatio(fill, foreground);
  if (foregroundContrast !== undefined && foregroundContrast >= 4.5) return foreground;
  if (fallback) {
    const fallbackContrast = contrastRatio(fill, fallback);
    if (fallbackContrast !== undefined && fallbackContrast >= 4.5) return fallback;
  }
  const blackContrast = contrastRatio(fill, "#000000");
  const whiteContrast = contrastRatio(fill, "#ffffff");
  if (blackContrast === undefined || whiteContrast === undefined) return foreground;
  return blackContrast >= whiteContrast ? "#000000" : "#ffffff";
}

export function buildDocumentThemeVariables(settings: DocumentSettings): {
  background: string;
  foreground: string;
  mutedForeground: string;
} {
  const requestedContrast = contrastRatio(settings.backgroundColor, settings.foregroundColor);
  const foreground = requestedContrast === undefined || requestedContrast >= 4.5
    ? settings.foregroundColor
    : readableTextColor(settings.backgroundColor, "#000000");
  for (let ratio = 0.72; ratio <= 1; ratio += 0.04) {
    const candidate = mixDocumentColors(settings.backgroundColor, foreground, Math.min(ratio, 1));
    if ((contrastRatio(settings.backgroundColor, candidate) ?? 4.5) >= 4.5) {
      return {
        background: settings.backgroundColor,
        foreground,
        mutedForeground: candidate,
      };
    }
  }
  return {
    background: settings.backgroundColor,
    foreground,
    mutedForeground: foreground,
  };
}

export function resolveMermaidTheme(settings: DocumentSettings): MermaidTheme {
  return settings.mermaidTheme ?? "base";
}

export function buildMermaidThemeVariables(settings: DocumentSettings): Record<string, string> {
  const documentTheme = buildDocumentThemeVariables(settings);
  const variables = settings.mermaidThemeVariables;
  const primaryColor = variables.primaryColor
    ?? mixDocumentColors(documentTheme.background, documentTheme.foreground, 0.08);
  const secondaryColor = variables.secondaryColor
    ?? mixDocumentColors(documentTheme.background, documentTheme.foreground, 0.04);
  const tertiaryColor = variables.tertiaryColor
    ?? mixDocumentColors(documentTheme.background, documentTheme.foreground, 0.02);
  const primaryTextColor = readableTextColor(
    primaryColor,
    variables.primaryTextColor ?? documentTheme.foreground,
    documentTheme.background,
  );
  const secondaryTextColor = readableTextColor(
    secondaryColor,
    variables.secondaryTextColor ?? documentTheme.foreground,
    documentTheme.background,
  );
  const tertiaryTextColor = readableTextColor(
    tertiaryColor,
    variables.tertiaryTextColor ?? documentTheme.foreground,
    documentTheme.background,
  );

  return {
    ...variables,
    background: documentTheme.background,
    primaryColor,
    primaryTextColor,
    primaryBorderColor: variables.primaryBorderColor
      ?? mixDocumentColors(documentTheme.background, documentTheme.foreground, 0.4),
    secondaryColor,
    secondaryTextColor,
    tertiaryColor,
    tertiaryTextColor,
    lineColor: variables.lineColor
      ?? mixDocumentColors(documentTheme.background, documentTheme.foreground, 0.65),
    textColor: readableTextColor(documentTheme.background, variables.textColor ?? documentTheme.foreground),
    nodeTextColor: readableTextColor(
      primaryColor,
      variables.nodeTextColor ?? primaryTextColor,
      documentTheme.background,
    ),
    clusterBkg: variables.clusterBkg ?? secondaryColor,
    clusterBorder: variables.clusterBorder
      ?? mixDocumentColors(documentTheme.background, documentTheme.foreground, 0.4),
    edgeLabelBackground: variables.edgeLabelBackground ?? documentTheme.background,
  };
}

export function parseDocumentSettings(frontMatter?: string): DocumentSettings {
  const result: DocumentSettings = {
    ...DEFAULT_SETTINGS,
    mermaidThemeVariables: {},
  };
  if (!frontMatter) return result;

  let section = "";
  let baseIndent = 0;
  let themeVariables = false;
  for (const line of frontMatter.split(/\r?\n/)) {
    const match = line.match(/^(\s*)([A-Za-z][A-Za-z0-9-]*):\s*(.*?)\s*$/);
    if (!match) continue;
    const [, indentation, rawKey, rawValue] = match;
    const indent = indentation.length;
    const key = rawKey.toLowerCase();
    const value = cleanValue(rawValue);

    if (indent === 0 && !value) {
      section = key;
      baseIndent = 0;
      themeVariables = false;
      continue;
    }
    if (section && indent <= baseIndent && value) {
      section = "";
      themeVariables = false;
    }

    if (section === "fastmd" || key.startsWith("fastmd-")) {
      const settingKey = key.startsWith("fastmd-") ? key.slice(7) : key;
      if (settingKey === "background" || settingKey === "background-color" || settingKey === "backgroundcolor") {
        result.backgroundColor = parseColor(value) ?? result.backgroundColor;
      } else if (settingKey === "foreground" || settingKey === "foreground-color" || settingKey === "color") {
        result.foregroundColor = parseColor(value) ?? result.foregroundColor;
      } else if (settingKey === "line-height" || settingKey === "lineheight") {
        result.lineHeight = parseLineHeight(value) ?? result.lineHeight;
      } else if (settingKey === "zoom") {
        result.zoom = parseZoom(value) ?? result.zoom;
      }
    }

    if (section === "mermaid") {
      const mermaidTheme = value.toLowerCase() as MermaidTheme;
      if (key === "theme" && MERMAID_THEMES.has(mermaidTheme)) {
        result.mermaidTheme = mermaidTheme;
      } else if (key === "themevariables" && !value) {
        themeVariables = true;
      } else if (themeVariables && value) {
        const color = parseColor(value);
        if (color) result.mermaidThemeVariables[rawKey] = color;
      }
    }

    if (indent === 0 && ["background", "background-color", "backgroundcolor"].includes(key)) {
      result.backgroundColor = parseColor(value) ?? result.backgroundColor;
    } else if (indent === 0 && ["foreground", "foreground-color", "color"].includes(key)) {
      result.foregroundColor = parseColor(value) ?? result.foregroundColor;
    } else if (indent === 0 && ["line-height", "lineheight"].includes(key)) {
      result.lineHeight = parseLineHeight(value) ?? result.lineHeight;
    }
  }

  return result;
}
