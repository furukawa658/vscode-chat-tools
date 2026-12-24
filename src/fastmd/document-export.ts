import * as vscode from "vscode";
import { execFile } from "node:child_process";
import { access, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { matchesImageSignature } from "./clipboard";

const execFileAsync = promisify(execFile);
const MAX_IMAGE_BYTES = 20_000_000;
const imageMimeTypes: Record<string, string> = {
  ".gif": "image/gif",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

export async function findHeadlessBrowser(): Promise<string | undefined> {
  const candidates = process.platform === "win32"
    ? [
      join(process.env["ProgramFiles(x86)"] ?? "", "Microsoft", "Edge", "Application", "msedge.exe"),
      join(process.env.ProgramFiles ?? "", "Microsoft", "Edge", "Application", "msedge.exe"),
      join(process.env.ProgramFiles ?? "", "Google", "Chrome", "Application", "chrome.exe"),
      join(process.env.LOCALAPPDATA ?? "", "Google", "Chrome", "Application", "chrome.exe"),
    ]
    : process.platform === "darwin"
      ? [
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      ]
      : [
        "/usr/bin/microsoft-edge",
        "/usr/bin/google-chrome",
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser",
      ];

  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      await access(candidate);
      return candidate;
    } catch {
      // Try the next supported system browser.
    }
  }
  return undefined;
}

function validateRelativeImagePath(sourceUri: vscode.Uri, relativePath: string): string | undefined {
  if (sourceUri.scheme !== "file" || /^(?:https?:|data:|vscode-webview:)/i.test(relativePath)) return undefined;
  const documentDirectory = dirname(sourceUri.fsPath);
  const targetPath = resolve(documentDirectory, relativePath);
  const relativeTarget = relative(documentDirectory, targetPath);
  if (isAbsolute(relativeTarget) || relativeTarget === ".." || relativeTarget.startsWith(`..${sep}`)) return undefined;
  const mimeType = imageMimeTypes[extname(targetPath).toLowerCase()];
  return mimeType ? targetPath : undefined;
}

export async function readExportImageAssets(
  sourceUri: vscode.Uri,
  relativePaths: readonly string[],
): Promise<Record<string, string>> {
  const assets: Record<string, string> = {};
  const documentDirectory = await realpath(dirname(sourceUri.fsPath)).catch(() => undefined);
  if (!documentDirectory) return assets;
  for (const relativePath of new Set(relativePaths)) {
    const targetPath = validateRelativeImagePath(sourceUri, relativePath);
    if (!targetPath) continue;
    try {
      const canonicalTarget = await realpath(targetPath);
      const canonicalRelative = relative(documentDirectory, canonicalTarget);
      if (isAbsolute(canonicalRelative) || canonicalRelative === ".." || canonicalRelative.startsWith(`..${sep}`)) continue;
      const bytes = await readFile(canonicalTarget);
      if (bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES) continue;
      const mimeType = imageMimeTypes[extname(targetPath).toLowerCase()];
      if (!mimeType || !matchesImageSignature(mimeType, Array.from(bytes.subarray(0, 12)))) continue;
      assets[relativePath] = `data:${mimeType};base64,${bytes.toString("base64")}`;
    } catch {
      continue;
    }
  }
  return assets;
}

async function promptForOutput(sourceUri: vscode.Uri, extension: "html" | "pdf" | "png"): Promise<vscode.Uri | undefined> {
  if (sourceUri.scheme !== "file") return undefined;
  const sourceExtension = extname(sourceUri.fsPath);
  const sourceBase = basename(sourceUri.fsPath, sourceExtension) || "document";
  const label = extension.toUpperCase();
  const filters: Record<string, string[]> = extension === "pdf"
    ? { PDF: ["pdf"] }
    : extension === "png"
      ? { PNG: ["png"] }
      : { HTML: ["html"] };
  return vscode.window.showSaveDialog({
    defaultUri: vscode.Uri.file(join(dirname(sourceUri.fsPath), `${sourceBase}.${extension}`)),
    filters,
    saveLabel: `Export ${label}`,
  });
}

async function openSavedFile(targetUri: vscode.Uri, label: string): Promise<void> {
  const action = `Open ${label}`;
  const selected = await vscode.window.showInformationMessage(
    `${label} saved: ${basename(targetUri.fsPath)}`,
    action,
  );
  if (selected === action) await vscode.env.openExternal(targetUri);
}

export async function exportHtml(html: string, sourceUri: vscode.Uri): Promise<boolean> {
  const targetUri = await promptForOutput(sourceUri, "html");
  if (!targetUri) return true;
  try {
    await vscode.workspace.fs.writeFile(targetUri, Buffer.from(html, "utf8"));
    await openSavedFile(targetUri, "HTML");
    return true;
  } catch (error) {
    vscode.window.showErrorMessage(`Fastmd could not export HTML: ${String(error)}`);
    return false;
  }
}

export async function exportPdf(html: string, sourceUri: vscode.Uri): Promise<boolean> {
  const browserPath = await findHeadlessBrowser();
  if (!browserPath) return false;
  const targetUri = await promptForOutput(sourceUri, "pdf");
  if (!targetUri) return true;

  const workDirectory = await mkdtemp(join(tmpdir(), "fastmd-pdf-"));
  const htmlPath = join(workDirectory, "document.html");
  try {
    await writeFile(htmlPath, html, "utf8");
    await vscode.window.withProgress({
      location: vscode.ProgressLocation.Notification,
      title: "Fastmd: exporting PDF",
      cancellable: false,
    }, async () => {
      await execFileAsync(browserPath, [
        "--headless=new",
        "--disable-gpu",
        "--no-first-run",
        "--no-default-browser-check",
        "--no-pdf-header-footer",
        `--user-data-dir=${join(workDirectory, "browser-profile")}`,
        `--print-to-pdf=${targetUri.fsPath}`,
        pathToFileURL(htmlPath).toString(),
      ], { timeout: 45_000, maxBuffer: 8_000_000 });
    });
    await openSavedFile(targetUri, "PDF");
    return true;
  } catch (error) {
    vscode.window.showErrorMessage(`Fastmd could not export PDF: ${String(error)}`);
    return false;
  } finally {
    await rm(workDirectory, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function exportPng(html: string, sourceUri: vscode.Uri): Promise<boolean> {
  const browserPath = await findHeadlessBrowser();
  if (!browserPath) return false;
  const targetUri = await promptForOutput(sourceUri, "png");
  if (!targetUri) return true;

  const workDirectory = await mkdtemp(join(tmpdir(), "fastmd-png-"));
  const htmlPath = join(workDirectory, "slide.html");
  try {
    await writeFile(htmlPath, html, "utf8");
    await vscode.window.withProgress({
      location: vscode.ProgressLocation.Notification,
      title: "Fastmd: exporting slide PNG",
      cancellable: false,
    }, async () => {
      await execFileAsync(browserPath, [
        "--headless=new",
        "--disable-gpu",
        "--hide-scrollbars",
        "--force-device-scale-factor=1",
        "--window-size=1600,900",
        "--no-first-run",
        "--no-default-browser-check",
        `--user-data-dir=${join(workDirectory, "browser-profile")}`,
        `--screenshot=${targetUri.fsPath}`,
        pathToFileURL(htmlPath).toString(),
      ], { timeout: 45_000, maxBuffer: 8_000_000 });
    });
    await openSavedFile(targetUri, "PNG");
    return true;
  } catch (error) {
    vscode.window.showErrorMessage(`Fastmd could not export PNG: ${String(error)}`);
    return false;
  } finally {
    await rm(workDirectory, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function saveMermaidImage(
  sourceUri: vscode.Uri,
  format: "svg" | "png",
  data: string,
  blockIndex?: number,
): Promise<"saved" | "cancelled" | "failed"> {
  if (sourceUri.scheme !== "file") return "failed";
  const sourceExtension = extname(sourceUri.fsPath);
  const sourceBase = basename(sourceUri.fsPath, sourceExtension) || "document";
  const diagramNumber = Number.isInteger(blockIndex) ? blockIndex! + 1 : 1;
  const defaultUri = vscode.Uri.file(join(dirname(sourceUri.fsPath), `${sourceBase}-diagram-${diagramNumber}.${format}`));
  try {
    const targetUri = await vscode.window.showSaveDialog({
      defaultUri,
      filters: format === "svg" ? { "SVG image": ["svg"] } : { "PNG image": ["png"] },
      saveLabel: `Save Mermaid ${format.toUpperCase()}`,
    });
    if (!targetUri) return "cancelled";
    await vscode.workspace.fs.writeFile(
      targetUri,
      format === "svg" ? Buffer.from(data, "utf8") : Buffer.from(data, "base64"),
    );
    return "saved";
  } catch {
    return "failed";
  }
}
