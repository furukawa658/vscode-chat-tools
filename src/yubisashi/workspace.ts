import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { classifyCoverage, CoverageResult } from "./coverage";
import { ContractDrift, detectContractDrift, extractCSharpBoundaryPoints, extractCSharpBounds, extractOpenApiBounds, extractSqlBounds, typescriptBounds } from "./contracts";
import { extractBoundaryPoints } from "./extractor";
import { analyzePruning, PruningFinding } from "./pruner";

const ignored = new Set([".git", "node_modules", "dist", "out", "bin", "obj", ".next", "coverage"]);

export function workspaceFiles(root: string, extensions: Set<string>): string[] {
  const files: string[] = [];
  const walk = (directory: string) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (ignored.has(entry.name)) continue;
      const path = join(directory, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (extensions.has(entry.name.slice(entry.name.lastIndexOf(".")).toLowerCase())) files.push(path);
    }
  };
  walk(root);
  return files;
}

function read(path: string): string {
  return readFileSync(path, "utf8");
}

export function boundaryGaps(root: string, maxResults = 100): Array<CoverageResult & { file: string }> {
  const sourceFiles = workspaceFiles(root, new Set([".ts", ".tsx", ".cs"])).filter((file) => !/\.(test|spec)\.[^.]+$/i.test(file) && !/Tests?\.cs$/i.test(file));
  const tests = workspaceFiles(root, new Set([".ts", ".tsx", ".cs"])).filter((file) => /\.(test|spec)\.[^.]+$/i.test(file) || /Tests?\.cs$/i.test(file)).map((file) => ({ fileName: relative(root, file), text: read(file) }));
  const gaps: Array<CoverageResult & { file: string }> = [];
  for (const file of sourceFiles) {
    const text = read(file);
    const points = file.toLowerCase().endsWith(".cs") ? extractCSharpBoundaryPoints(text, file) : extractBoundaryPoints(file, text);
    for (const point of points) {
      const coverage = classifyCoverage(point, tests);
      if (!coverage.complete) gaps.push({ ...coverage, file: relative(root, file) });
      if (gaps.length >= maxResults) return gaps;
    }
  }
  return gaps;
}

export function verifyFourTier(root: string): ContractDrift[] {
  const files = workspaceFiles(root, new Set([".ts", ".tsx", ".json", ".yaml", ".yml", ".cs", ".sql"]));
  const bounds = files.flatMap((file) => {
    const text = read(file);
    if (/openapi|swagger/i.test(file) || /\.ya?ml$|\.json$/i.test(file)) {
      if (/openapi|swagger/i.test(text)) return extractOpenApiBounds(text, relative(root, file));
    }
    if (/\.cs$/i.test(file)) return [...extractCSharpBounds(text, relative(root, file)), ...extractSqlBounds(text, relative(root, file))];
    if (/\.sql$/i.test(file)) return extractSqlBounds(text, relative(root, file));
    if (/\.tsx?$/i.test(file) && !/\.(test|spec)\.tsx?$/i.test(file)) return typescriptBounds(text, relative(root, file));
    return [];
  });
  return detectContractDrift(bounds);
}

export function pruningSuggestions(root: string, maxResults = 100): Array<PruningFinding & { file: string }> {
  const sourceTexts = workspaceFiles(root, new Set([".ts", ".tsx"])).filter((file) => !/\.(test|spec)\.tsx?$/i.test(file));
  const boundaries = new Set(sourceTexts.flatMap((file) => extractBoundaryPoints(file, read(file))).flatMap((point) => point.candidates.map((candidate) => candidate.literal)));
  const testFiles = workspaceFiles(root, new Set([".ts", ".tsx", ".cs"])).filter((file) => /\.(test|spec)\.tsx?$/i.test(file) || /Tests?\.cs$/i.test(file));
  return testFiles.flatMap((file) => analyzePruning(relative(root, file), read(file), boundaries).map((finding) => ({ ...finding, file: relative(root, file) }))).slice(0, maxResults);
}
