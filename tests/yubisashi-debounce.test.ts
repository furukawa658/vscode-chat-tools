import { describe, expect, test } from "bun:test";
import { createKeyedDebouncer } from "../src/yubisashi/debounce";
import { isIgnoredYubisashiPath } from "../src/yubisashi/path-filter";

describe("Yubisashi refresh scheduling", () => {
  test("同じ文書の連続変更は最後の内容だけを処理する", async () => {
    const seen: number[] = [];
    const debouncer = createKeyedDebouncer<string, number>((value) => { seen.push(value); }, 10);

    debouncer.schedule("sample.ts", 1);
    debouncer.schedule("sample.ts", 2);
    await Bun.sleep(30);

    expect(seen).toEqual([2]);
    debouncer.dispose();
  });

  test("処理中の同じ文書は並列実行せず最後の変更だけを続けて処理する", async () => {
    const started: number[] = [];
    const completed: number[] = [];
    let releaseFirst: (() => void) | undefined;
    const firstFinished = new Promise<void>((resolve) => { releaseFirst = resolve; });
    const debouncer = createKeyedDebouncer<string, number>(async (value) => {
      started.push(value);
      if (value === 1) await firstFinished;
      completed.push(value);
    }, 10, 2);

    debouncer.schedule("sample.ts", 1);
    await Bun.sleep(20);
    debouncer.schedule("sample.ts", 2);
    debouncer.schedule("sample.ts", 3);
    await Bun.sleep(20);

    expect(started).toEqual([1]);
    releaseFirst!();
    await Bun.sleep(30);

    expect(completed).toEqual([1, 3]);
    debouncer.dispose();
  });

  test("異なる文書の再解析も設定した最大並列数を超えない", async () => {
    let active = 0;
    let maxActive = 0;
    const debouncer = createKeyedDebouncer<string, number>(async () => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await Bun.sleep(30);
      active -= 1;
    }, 5, 2);

    for (let index = 0; index < 6; index += 1) debouncer.schedule(`sample-${index}.ts`, index);
    await Bun.sleep(130);

    expect(maxActive).toBeLessThanOrEqual(2);
    debouncer.dispose();
  });

  test("待ち行列中に取り消して再予約した文書も遅延を守る", async () => {
    const started: string[] = [];
    let release: (() => void) | undefined;
    const blocker = new Promise<void>((resolve) => { release = resolve; });
    const debouncer = createKeyedDebouncer<string, string>(async (value) => {
      started.push(value);
      if (value === "blocker") await blocker;
    }, 20, 1);

    debouncer.schedule("blocker", "blocker");
    await Bun.sleep(30);
    debouncer.schedule("sample", "old");
    await Bun.sleep(30);
    debouncer.cancel("sample");
    debouncer.schedule("sample", "new");
    release!();
    await Bun.sleep(10);

    expect(started).toEqual(["blocker"]);
    await Bun.sleep(20);
    expect(started).toEqual(["blocker", "new"]);
    debouncer.dispose();
  });

  test("生成物や依存関係のテストイベントを無視する", () => {
    expect(isIgnoredYubisashiPath("C:/repo/node_modules/pkg/example.test.ts")).toBe(true);
    expect(isIgnoredYubisashiPath("C:/repo/bin/Debug/App.Tests.cs")).toBe(true);
    expect(isIgnoredYubisashiPath("C:/repo/tests/order.test.ts")).toBe(false);
  });

  test("破棄後は予約済みの再解析を実行しない", async () => {
    let calls = 0;
    const debouncer = createKeyedDebouncer<string, undefined>(() => { calls += 1; }, 10);

    debouncer.schedule("sample.ts", undefined);
    debouncer.dispose();
    await Bun.sleep(30);

    expect(calls).toBe(0);
  });

  test("破棄中に実行済みの処理を終えても後続処理を開始しない", async () => {
    const started: number[] = [];
    let release: (() => void) | undefined;
    const blocker = new Promise<void>((resolve) => { release = resolve; });
    const debouncer = createKeyedDebouncer<string, number>(async (value) => {
      started.push(value);
      if (value === 1) await blocker;
    }, 10);

    debouncer.schedule("sample.ts", 1);
    await Bun.sleep(20);
    debouncer.schedule("sample.ts", 2);
    debouncer.dispose();
    release!();
    await Bun.sleep(30);

    expect(started).toEqual([1]);
  });
});
