import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..", "extensions", "block-move");
const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

test("Block Move contributes an optional custom text editor for supported formats", () => {
  expect(manifest.contributes.customEditors).toEqual([
    {
      viewType: "blockMove.editor",
      displayName: "Block Move",
      selector: [
        { filenamePattern: "*.json" },
        { filenamePattern: "*.jsonc" },
        { filenamePattern: "*.yaml" },
        { filenamePattern: "*.yml" },
      ],
      priority: "option",
    },
  ]);
  expect(manifest.activationEvents).toContain("onCustomEditor:blockMove.editor");
  expect(manifest.files).toContain("LICENSE");
});

test("Block Move exposes open and source-return commands", () => {
  const commands = manifest.contributes.commands.map((command: { command: string }) => command.command);
  expect(commands).toContain("block-move.open");
  expect(commands).toContain("block-move.openSource");
  expect(manifest.contributes.menus["editor/title"]).toContainEqual(expect.objectContaining({
    command: "block-move.openSource",
    when: "activeCustomEditorId == blockMove.editor",
  }));
});
