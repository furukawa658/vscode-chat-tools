import { stat } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import type { BridgeRequest } from "./protocol";

export interface TokenSavingsRecord {
  calls: number;
  savedTokens: number;
  baselineTokens: number;
  actualTokens: number;
}

export interface TokenSavingsSnapshot {
  dateKey: string;
  todaySavedTokens: number;
  totalSavedTokens: number;
  todayCalls: number;
  byTool: Record<string, TokenSavingsRecord>;
}

interface TokenSavingsStorage {
  get<T>(key: string): T | undefined;
  update(key: string, value: unknown): Thenable<void>;
}

interface DisposableHandle {
  dispose(): void;
}

interface SavingsTarget {
  paths: string[];
  baselineFactor: number;
}

const STORAGE_KEY = "repomap.tokenSavings.v1";
const CHARS_PER_TOKEN = 3.8;
const TRACKED_METHODS = new Set<BridgeRequest["method"]>([
  "get_project_tree",
  "get_symbol_tree",
  "read_file_range",
  "find_symbol_callers",
  "analyze_diff_impact",
  "get_symbol_type_context",
]);

export function estimateTokensFromChars(charLength: number): number {
  if (!Number.isFinite(charLength) || charLength <= 0) return 0;
  return Math.ceil(charLength / CHARS_PER_TOKEN);
}

function todayKey(now: Date): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonNegativeInteger(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.floor(value))
    : 0;
}

function sanitizeToolRecord(value: unknown): TokenSavingsRecord | undefined {
  if (!isRecord(value)) return undefined;
  return {
    calls: nonNegativeInteger(value.calls),
    savedTokens: nonNegativeInteger(value.savedTokens),
    baselineTokens: nonNegativeInteger(value.baselineTokens),
    actualTokens: nonNegativeInteger(value.actualTokens),
  };
}

function collectFilePaths(value: unknown, paths: Set<string>): void {
  if (Array.isArray(value)) {
    for (const item of value) collectFilePaths(item, paths);
    return;
  }
  if (!isRecord(value)) return;
  if (typeof value.filePath === "string" && !isAbsolute(value.filePath) && !value.filePath.includes("://")) {
    paths.add(value.filePath);
  }
  for (const nested of Object.values(value)) collectFilePaths(nested, paths);
}

function targetForTool(
  method: BridgeRequest["method"],
  params: Record<string, unknown>,
  result: unknown,
): SavingsTarget | undefined {
  if (!TRACKED_METHODS.has(method)) return undefined;
  const paths = new Set<string>();
  if (typeof params.filePath === "string") paths.add(params.filePath);
  if (method === "get_project_tree" && isRecord(result) && Array.isArray(result.files)) {
    for (const filePath of result.files) if (typeof filePath === "string") paths.add(filePath);
    return { paths: [...paths], baselineFactor: 0.2 };
  }
  collectFilePaths(result, paths);
  return { paths: [...paths], baselineFactor: 1 };
}

export class TokenSavingsTracker {
  private state: TokenSavingsSnapshot;
  private readonly listeners = new Set<(snapshot: TokenSavingsSnapshot) => void>();

  constructor(
    private readonly storage: TokenSavingsStorage,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.state = this.loadState();
  }

  onDidChange(listener: (snapshot: TokenSavingsSnapshot) => void): DisposableHandle {
    this.listeners.add(listener);
    return { dispose: () => { this.listeners.delete(listener); } };
  }

  getSnapshot(): TokenSavingsSnapshot {
    this.rollToTodayIfNeeded();
    return structuredClone(this.state);
  }

  async recordToolSavings(
    method: BridgeRequest["method"],
    workspaceRoot: string,
    params: Record<string, unknown>,
    result: unknown,
  ): Promise<number | undefined> {
    const target = targetForTool(method, params, result);
    if (!target || target.paths.length === 0) return undefined;
    const absoluteRoot = resolve(workspaceRoot);
    const absolutePaths = target.paths
      .map((filePath) => resolve(absoluteRoot, filePath))
      .filter((filePath) => {
        const fromRoot = relative(absoluteRoot, filePath);
        return fromRoot !== ".." && !fromRoot.startsWith(`..${sep}`) && !isAbsolute(fromRoot);
      });
    if (absolutePaths.length === 0) return undefined;
    return await this.recordFileBasedSavings(
      `chizu_${method}`,
      absolutePaths,
      JSON.stringify(result),
      target.baselineFactor,
    );
  }

  async recordFileBasedSavings(
    toolName: string,
    targetFilePaths: readonly string[],
    actualResponseText: string,
    baselineFactor = 1,
  ): Promise<number> {
    const uniquePaths = [...new Set(targetFilePaths)];
    const sizes = await Promise.all(uniquePaths.map(async (filePath) => {
      try {
        return (await stat(filePath)).size;
      } catch {
        return 0;
      }
    }));
    const baselineChars = Math.max(0, sizes.reduce((total, size) => total + size, 0) * baselineFactor);
    return await this.recordRawTokens(
      toolName,
      estimateTokensFromChars(baselineChars),
      estimateTokensFromChars(actualResponseText.length),
    );
  }

  async recordRawTokens(toolName: string, baselineTokens: number, actualTokens: number): Promise<number> {
    this.rollToTodayIfNeeded();
    const normalizedBaseline = nonNegativeInteger(baselineTokens);
    const normalizedActual = nonNegativeInteger(actualTokens);
    const savedTokens = Math.max(0, normalizedBaseline - normalizedActual);
    this.state.todaySavedTokens += savedTokens;
    this.state.totalSavedTokens += savedTokens;
    this.state.todayCalls += 1;
    const current = this.state.byTool[toolName] ?? {
      calls: 0,
      savedTokens: 0,
      baselineTokens: 0,
      actualTokens: 0,
    };
    current.calls += 1;
    current.savedTokens += savedTokens;
    current.baselineTokens += normalizedBaseline;
    current.actualTokens += normalizedActual;
    this.state.byTool[toolName] = current;
    await this.persist();
    return savedTokens;
  }

  async reset(): Promise<void> {
    this.state = this.emptyState();
    await this.persist();
  }

  dispose(): void {
    this.listeners.clear();
  }

  private emptyState(): TokenSavingsSnapshot {
    return {
      dateKey: todayKey(this.now()),
      todaySavedTokens: 0,
      totalSavedTokens: 0,
      todayCalls: 0,
      byTool: {},
    };
  }

  private loadState(): TokenSavingsSnapshot {
    const saved = this.storage.get<TokenSavingsSnapshot>(STORAGE_KEY);
    if (!isRecord(saved) || typeof saved.dateKey !== "string") return this.emptyState();
    const byTool: Record<string, TokenSavingsRecord> = {};
    if (isRecord(saved.byTool)) {
      for (const [toolName, record] of Object.entries(saved.byTool)) {
        const sanitized = sanitizeToolRecord(record);
        if (sanitized) byTool[toolName] = sanitized;
      }
    }
    const isToday = saved.dateKey === todayKey(this.now());
    return {
      dateKey: todayKey(this.now()),
      todaySavedTokens: isToday ? nonNegativeInteger(saved.todaySavedTokens) : 0,
      totalSavedTokens: nonNegativeInteger(saved.totalSavedTokens),
      todayCalls: isToday ? nonNegativeInteger(saved.todayCalls) : 0,
      byTool,
    };
  }

  private rollToTodayIfNeeded(): void {
    const currentDate = todayKey(this.now());
    if (this.state.dateKey === currentDate) return;
    this.state = {
      ...this.state,
      dateKey: currentDate,
      todaySavedTokens: 0,
      todayCalls: 0,
    };
  }

  private async persist(): Promise<void> {
    const snapshot = this.getSnapshot();
    for (const listener of this.listeners) listener(snapshot);
    await this.storage.update(STORAGE_KEY, snapshot);
  }
}
