import { describe, expect, test } from "bun:test";
import { createSessionOptions } from "../src/tsugi/session-options";
import { renderSidebarHtml } from "../src/tsugi/sidebar";

const files = [
  { path: "/missing/alpha.jsonl", mtimeMs: 1000 },
  { path: "/missing/beta.jsonl", mtimeMs: 2000 },
];

describe("Tsugi session list", () => {
  test("builds lightweight options without reading session files", () => {
    const options = createSessionOptions(files);
    expect(options.map((option) => option.id)).toEqual(["alpha", "beta"]);
    expect(options.map((option) => option.title)).toEqual(["Chat alpha", "Chat beta"]);
    expect(options[0].requestCount).toBeUndefined();
  });

  test("adds cached details only to the selected session", () => {
    const options = createSessionOptions(files, {
      path: files[1].path,
      title: "Selected chat",
      requestCount: 7,
      usagePercent: 42,
    });
    expect(options[0].title).toBe("Chat alpha");
    expect(options[1]).toMatchObject({
      title: "Selected chat",
      requestCount: 7,
      usagePercent: 42,
    });
  });

  test("renders unknown exchange counts without placeholder text", () => {
    const html = renderSidebarHtml({
      language: "en",
      credits: 20,
      mode: "summary-decisions",
      autoOpen: true,
      sessionOptions: createSessionOptions(files),
      nonce: "test",
    });
    expect(html).toContain("Chat alpha");
    expect(html).not.toContain("undefined exchanges");
  });
});
