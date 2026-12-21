import { describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { estimateTokensFromChars, TokenSavingsTracker, type TokenSavingsSnapshot } from "../src/chizu/token-savings";

function createStorage() {
  const values = new Map<string, unknown>();
  return {
    get<T>(key: string): T | undefined {
      return values.get(key) as T | undefined;
    },
    async update(key: string, value: unknown): Promise<void> {
      values.set(key, structuredClone(value));
    },
  };
}

describe("Chizu token savings", () => {
  test("estimates tokens and clamps invalid values", () => {
    expect(estimateTokensFromChars(0)).toBe(0);
    expect(estimateTokensFromChars(-10)).toBe(0);
    expect(estimateTokensFromChars(Number.NaN)).toBe(0);
    expect(estimateTokensFromChars(380)).toBe(100);
    expect(estimateTokensFromChars(381)).toBe(101);
  });

  test("deduplicates files and records the bounded response delta", async () => {
    const directory = await mkdtemp(join(tmpdir(), "chizu-savings-"));
    try {
      const firstPath = join(directory, "first.ts");
      const secondPath = join(directory, "second.ts");
      await writeFile(firstPath, "x".repeat(3_800));
      await writeFile(secondPath, "y".repeat(7_600));
      const tracker = new TokenSavingsTracker(createStorage());
      const events: number[] = [];
      tracker.onDidChange((snapshot) => events.push(snapshot.todaySavedTokens));

      const saved = await tracker.recordFileBasedSavings(
        "chizu_find_symbol_callers",
        [firstPath, secondPath, firstPath],
        "z".repeat(380),
      );

      expect(saved).toBe(2_900);
      expect(events).toEqual([2_900]);
      expect(tracker.getSnapshot()).toMatchObject({
        todaySavedTokens: 2_900,
        totalSavedTokens: 2_900,
        todayCalls: 1,
        byTool: {
          chizu_find_symbol_callers: {
            calls: 1,
            savedTokens: 2_900,
            baselineTokens: 3_000,
            actualTokens: 100,
          },
        },
      });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("rolls daily counters while preserving all-time savings", async () => {
    let now = new Date(2026, 11, 16, 10, 0, 0);
    const tracker = new TokenSavingsTracker(createStorage(), () => now);
    await tracker.recordRawTokens("chizu_get_project_tree", 10_000, 1_000);
    now = new Date(2026, 11, 17, 9, 0, 0);

    expect(tracker.getSnapshot()).toMatchObject({
      dateKey: "2026-12-17",
      todaySavedTokens: 0,
      totalSavedTokens: 9_000,
      todayCalls: 0,
    });
  });

  test("persists snapshots and resets all counters", async () => {
    const storage = createStorage();
    const first = new TokenSavingsTracker(storage);
    await first.recordRawTokens("chizu_get_symbol_tree", 1_000, 100);

    const restored = new TokenSavingsTracker(storage);
    expect(restored.getSnapshot().totalSavedTokens).toBe(900);
    await restored.reset();
    expect(restored.getSnapshot()).toEqual({
      dateKey: expect.any(String),
      todaySavedTokens: 0,
      totalSavedTokens: 0,
      todayCalls: 0,
      byTool: {},
    } satisfies Partial<TokenSavingsSnapshot>);
  });

  test("maps project-tree file lists to one bounded baseline", async () => {
    const directory = await mkdtemp(join(tmpdir(), "chizu-project-savings-"));
    try {
      await writeFile(join(directory, "app.ts"), "x".repeat(3_800));
      const tracker = new TokenSavingsTracker(createStorage());
      const saved = await tracker.recordToolSavings(
        "get_project_tree",
        directory,
        {},
        { files: ["app.ts"], tree: "short" },
      );
      expect(saved).toBeGreaterThan(0);
      expect(tracker.getSnapshot().byTool.chizu_get_project_tree?.baselineTokens).toBe(200);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("sanitizes corrupt persisted counters and non-finite inputs", async () => {
    const now = new Date(2026, 11, 21, 10, 0, 0);
    const storage = createStorage();
    await storage.update("repomap.tokenSavings.v1", {
      dateKey: "2026-12-21",
      todaySavedTokens: "bad",
      totalSavedTokens: Number.POSITIVE_INFINITY,
      todayCalls: -3,
      byTool: {
        invalid: { calls: "bad", savedTokens: -2, baselineTokens: Number.NaN, actualTokens: 4.9 },
      },
    });
    const tracker = new TokenSavingsTracker(storage, () => now);
    expect(tracker.getSnapshot()).toEqual({
      dateKey: "2026-12-21",
      todaySavedTokens: 0,
      totalSavedTokens: 0,
      todayCalls: 0,
      byTool: {
        invalid: { calls: 0, savedTokens: 0, baselineTokens: 0, actualTokens: 4 },
      },
    });

    await tracker.recordRawTokens("safe", Number.NaN, Number.POSITIVE_INFINITY);
    expect(tracker.getSnapshot().byTool.safe).toEqual({
      calls: 1,
      savedTokens: 0,
      baselineTokens: 0,
      actualTokens: 0,
    });
  });

  test("rejects workspace-escaping paths from the baseline", async () => {
    const tracker = new TokenSavingsTracker(createStorage());
    const saved = await tracker.recordToolSavings(
      "get_symbol_tree",
      join(tmpdir(), "repomap-workspace"),
      { filePath: "../secret.ts" },
      { filePath: "../secret.ts", symbols: [] },
    );
    expect(saved).toBeUndefined();
    expect(tracker.getSnapshot().todayCalls).toBe(0);
  });

  test("updates listeners even when persistence rejects", async () => {
    const storage = {
      get<T>(_key: string): T | undefined {
        return undefined;
      },
      async update(_key: string, _value: unknown): Promise<void> {
        throw new Error("disk full");
      },
    };
    const tracker = new TokenSavingsTracker(storage);
    const events: number[] = [];
    tracker.onDidChange((snapshot) => events.push(snapshot.todaySavedTokens));

    await expect(tracker.recordRawTokens("chizu_read_file_range", 100, 25)).rejects.toThrow("disk full");
    expect(events).toEqual([75]);
    expect(tracker.getSnapshot().todaySavedTokens).toBe(75);
  });
});
