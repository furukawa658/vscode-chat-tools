import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { FastmdCore } from "../src/fastmd/wasm";

let corePromise: Promise<FastmdCore> | undefined;

function core(): Promise<FastmdCore> {
  return corePromise ??= FastmdCore.load(resolve("extensions/fastmd"));
}

test("Fastmd WASM parses supported Markdown blocks", async () => {
  const fastmd = await core();
  const blocks = fastmd.markdownToBlocks("# 予定\n\n本文です。\n\n```mermaid\ngraph TD\n  A --> B\n```\n\n| 項目 | 値 |\n| --- | ---: |\n| 件数 | 3 |\n");
  expect(blocks.map((block) => block.type)).toEqual(["heading", "paragraph", "code", "table"]);
  expect(blocks[2]).toMatchObject({ language: "mermaid" });
  expect(blocks[3]).toMatchObject({ alignments: ["none", "right"] });
});

test("Fastmd WASM serializes visual block edits to canonical Markdown", async () => {
  const fastmd = await core();
  const markdown = fastmd.blocksToMarkdown([
    { type: "heading", level: 2, text: "更新履歴" },
    { type: "paragraph", text: "内容を**更新**した。" },
    { type: "table", alignments: ["left", "right"], rows: [["日付", "件数"], ["2026-12-01", "4"]] },
  ]);
  expect(markdown).toBe("## 更新履歴\n\n内容を**更新**した。\n\n| 日付 | 件数 |\n| :--- | ---: |\n| 2026-12-01 | 4 |\n");
  expect(fastmd.markdownToBlocks(markdown)).toHaveLength(3);
});

test("Fastmd WASM processes a 2,000-block document within one second", async () => {
  const fastmd = await core();
  const markdown = Array.from({ length: 2000 }, (_, index) => `Paragraph ${index}.`).join("\n\n");
  const started = performance.now();
  const blocks = fastmd.markdownToBlocks(markdown);
  const serialized = fastmd.blocksToMarkdown(blocks);
  const elapsed = performance.now() - started;
  expect(blocks).toHaveLength(2000);
  expect(serialized.length).toBeGreaterThan(markdown.length);
  expect(elapsed).toBeLessThan(1000);
});
