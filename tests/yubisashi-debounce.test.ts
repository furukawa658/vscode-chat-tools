import { describe, expect, test } from "bun:test";
import { createKeyedDebouncer } from "../src/yubisashi/debounce";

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

  test("破棄後は予約済みの再解析を実行しない", async () => {
    let calls = 0;
    const debouncer = createKeyedDebouncer<string, undefined>(() => { calls += 1; }, 10);

    debouncer.schedule("sample.ts", undefined);
    debouncer.dispose();
    await Bun.sleep(30);

    expect(calls).toBe(0);
  });
});
