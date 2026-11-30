import ignore from "ignore";
import { readFile, readdir, stat } from "node:fs/promises";
import { basename, join, relative, resolve } from "node:path";
import type { AstCache } from "./cache";
import type { AstSymbol } from "./ast";

interface IgnoreRule {
  basePath: string;
  matcher: ignore.Ignore;
}

interface ProjectFile {
  name: string;
  relativePath: string;
  absolutePath: string;
}

interface ProjectDirectory {
  name: string;
  directories: ProjectDirectory[];
  files: ProjectFile[];
}

export interface ProjectTreeOptions {
  maxDepth?: number;
  maxFiles?: number;
  includeSymbols?: boolean;
  symbolDepth?: 1 | 2;
  subDir?: string;
}

export interface ProjectTreeResult {
  fileCount: number;
  truncated: boolean;
  files: string[];
  dependencies: Record<string, string[]>;
  tree: string;
}

const defaultIgnores = [
  ".git/",
  "node_modules/",
  ".vs/",
  ".vscode-test/",
  "bin/",
  "obj/",
  "dist/",
  "out/",
  "coverage/",
  "__pycache__/",
  ".venv/",
];

function portable(value: string): string {
  return value.replaceAll("\\", "/");
}

export class ProjectTreeBuilder {
  constructor(
    private readonly workspaceRoot: string,
    private readonly astCache: AstCache,
    private readonly isSupported: (filePath: string) => boolean,
  ) {}

  async build(options: ProjectTreeOptions = {}): Promise<ProjectTreeResult> {
    const maxDepth = Math.max(1, Math.min(20, options.maxDepth ?? 6));
    const maxFiles = Math.max(1, Math.min(10_000, options.maxFiles ?? 2_000));
    const includeSymbols = options.includeSymbols ?? true;
    const targetRoot = resolve(this.workspaceRoot, options.subDir ?? ".");
    const targetRelative = portable(relative(resolve(this.workspaceRoot), targetRoot));
    if (targetRelative === ".." || targetRelative.startsWith("../")) {
      throw new Error("subDir must be inside the workspace");
    }

    const state = { fileCount: 0, truncated: false };
    const rules: IgnoreRule[] = [{ basePath: resolve(this.workspaceRoot), matcher: ignore().add(defaultIgnores) }];
    const root = await this.scanDirectory(targetRoot, 0, maxDepth, maxFiles, rules, state);
    const supportedFiles: ProjectFile[] = [];
    this.collectSupported(root, supportedFiles);
    const symbolMap = new Map<string, AstSymbol[]>();
    const dependencyMap = new Map<string, string[]>();
    await this.populateSymbols(supportedFiles, symbolMap, dependencyMap, 12, includeSymbols);

    const symbolDepth = state.fileCount > 80 ? 1 : (options.symbolDepth ?? 2);
    const lines = [`${options.subDir ? portable(options.subDir) : basename(resolve(this.workspaceRoot))}/ (${state.fileCount} files${state.truncated ? ", truncated" : ""})`];
    this.renderDirectory(root, "", includeSymbols, symbolDepth, symbolMap, lines);
    if (state.truncated) lines.push(`... truncated at ${maxFiles} files; use subDir for a smaller map`);
    return {
      fileCount: state.fileCount,
      truncated: state.truncated,
      files: supportedFiles.map((file) => file.relativePath),
      dependencies: Object.fromEntries([...dependencyMap].sort(([left], [right]) => left.localeCompare(right))),
      tree: lines.join("\n"),
    };
  }

  private async scanDirectory(
    absolutePath: string,
    depth: number,
    maxDepth: number,
    maxFiles: number,
    parentRules: IgnoreRule[],
    state: { fileCount: number; truncated: boolean },
  ): Promise<ProjectDirectory> {
    const node: ProjectDirectory = { name: basename(absolutePath), directories: [], files: [] };
    if (depth > maxDepth || state.fileCount >= maxFiles) return node;

    const rules = [...parentRules];
    try {
      const content = await readFile(join(absolutePath, ".gitignore"), "utf8");
      rules.push({ basePath: absolutePath, matcher: ignore().add(content) });
    } catch {}

    let entries;
    try {
      entries = await readdir(absolutePath, { withFileTypes: true });
    } catch {
      return node;
    }
    entries.sort((left, right) => {
      if (left.isDirectory() !== right.isDirectory()) return left.isDirectory() ? -1 : 1;
      return left.name.localeCompare(right.name);
    });

    for (const entry of entries) {
      if (state.fileCount >= maxFiles) {
        state.truncated = true;
        break;
      }
      if (entry.isSymbolicLink()) continue;
      const childAbsolute = join(absolutePath, entry.name);
      if (entry.isDirectory()) {
        if (this.isIgnored(childAbsolute, true, rules)) continue;
        const child = await this.scanDirectory(childAbsolute, depth + 1, maxDepth, maxFiles, rules, state);
        if (child.directories.length > 0 || child.files.length > 0) node.directories.push(child);
        continue;
      }
      if (!entry.isFile() || this.isIgnored(childAbsolute, false, rules)) continue;
      state.fileCount += 1;
      node.files.push({
        name: entry.name,
        relativePath: portable(relative(resolve(this.workspaceRoot), childAbsolute)),
        absolutePath: childAbsolute,
      });
    }
    return node;
  }

  private isIgnored(absolutePath: string, directory: boolean, rules: IgnoreRule[]): boolean {
    let ignored = false;
    for (const rule of rules) {
      const local = portable(relative(rule.basePath, absolutePath));
      if (!local || local === ".." || local.startsWith("../")) continue;
      const tested = rule.matcher.test(`${local}${directory ? "/" : ""}`);
      if (tested.ignored) ignored = true;
      if (tested.unignored) ignored = false;
    }
    return ignored;
  }

  private collectSupported(directory: ProjectDirectory, files: ProjectFile[]): void {
    for (const file of directory.files) if (this.isSupported(file.absolutePath)) files.push(file);
    for (const child of directory.directories) this.collectSupported(child, files);
  }

  private async populateSymbols(files: ProjectFile[], symbolMap: Map<string, AstSymbol[]>, dependencyMap: Map<string, string[]>, batchSize: number, includeSymbols: boolean): Promise<void> {
    for (let index = 0; index < files.length; index += batchSize) {
      await Promise.all(files.slice(index, index + batchSize).map(async (file) => {
        try {
          const [source, info] = await Promise.all([readFile(file.absolutePath, "utf8"), stat(file.absolutePath)]);
          const extraction = await this.astCache.get(file.absolutePath, `disk:${info.mtimeMs}`, source);
          if (includeSymbols && extraction.symbols.length > 0) symbolMap.set(file.relativePath, extraction.symbols);
          if (extraction.imports?.length) dependencyMap.set(file.relativePath, extraction.imports);
        } catch {}
      }));
    }
  }

  private renderDirectory(
    directory: ProjectDirectory,
    prefix: string,
    includeSymbols: boolean,
    symbolDepth: 1 | 2,
    symbolMap: Map<string, AstSymbol[]>,
    output: string[],
  ): void {
    const entries = [
      ...directory.directories.map((child) => ({ kind: "directory" as const, name: `${child.name}/`, child })),
      ...directory.files.map((file) => ({ kind: "file" as const, name: file.name, file })),
    ];
    entries.forEach((entry, index) => {
      const last = index === entries.length - 1;
      const branch = last ? "└── " : "├── ";
      const nextPrefix = `${prefix}${last ? "    " : "│   "}`;
      output.push(`${prefix}${branch}${entry.name}`);
      if (entry.kind === "directory") {
        this.renderDirectory(entry.child, nextPrefix, includeSymbols, symbolDepth, symbolMap, output);
        return;
      }
      if (!includeSymbols) return;
      const symbols = symbolMap.get(entry.file.relativePath);
      if (symbols) this.renderSymbols(symbols, nextPrefix, 1, symbolDepth, output);
    });
  }

  private renderSymbols(symbols: AstSymbol[], prefix: string, depth: number, maxDepth: number, output: string[]): void {
    const flattened = symbols.flatMap((symbol) => symbol.kind === "namespace" ? symbol.children : [symbol]);
    flattened.forEach((symbol, index) => {
      const last = index === flattened.length - 1;
      const branch = last ? "└── " : "├── ";
      const hidden = symbol.children.length > 0 && depth >= maxDepth ? ` (+${symbol.children.length} members)` : "";
      output.push(`${prefix}${branch}[${symbol.kind}] ${symbol.name} (L${symbol.startLine + 1}-${symbol.endLine + 1})${hidden}`);
      if (depth < maxDepth && symbol.children.length > 0) {
        this.renderSymbols(symbol.children, `${prefix}${last ? "    " : "│   "}`, depth + 1, maxDepth, output);
      }
    });
  }
}
