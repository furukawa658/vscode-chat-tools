import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildExternalMcpConfigJson,
  REPOMAP_INSTRUCTIONS,
  SECTION_MARKER_END,
  SECTION_MARKER_START,
  upsertMarkedSection,
} from "../src/chizu/agent-instructions";

const block = `${SECTION_MARKER_START}\nRepoMap V2\n${SECTION_MARKER_END}`;

describe("RepoMap agent setup", () => {
  test("creates nested instruction files", async () => {
    const directory = await mkdtemp(join(tmpdir(), "repomap-create-"));
    try {
      const target = join(directory, ".github", "copilot-instructions.md");
      expect(await upsertMarkedSection(target, block)).toBe("created");
      expect(await readFile(target, "utf8")).toBe(`${block}\n`);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("preserves existing instructions while appending and updating one marked section", async () => {
    const directory = await mkdtemp(join(tmpdir(), "repomap-update-"));
    try {
      const target = join(directory, "CLAUDE.md");
      const original = "# Project Rules\n- Keep TypeScript strict.\n";
      await writeFile(target, original);
      expect(await upsertMarkedSection(target, block)).toBe("appended");
      const appended = await readFile(target, "utf8");
      expect(appended).toContain(original);
      expect(appended).toContain(block);

      const replacement = `${SECTION_MARKER_START}\nRepoMap V3\n${SECTION_MARKER_END}`;
      expect(await upsertMarkedSection(target, replacement)).toBe("updated");
      const updated = await readFile(target, "utf8");
      expect(updated).toContain(original);
      expect(updated).toContain(replacement);
      expect(updated.split(SECTION_MARKER_START)).toHaveLength(2);
      expect(updated.split(SECTION_MARKER_END)).toHaveLength(2);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("refuses incomplete markers instead of overwriting user rules", async () => {
    const directory = await mkdtemp(join(tmpdir(), "repomap-markers-"));
    try {
      const target = join(directory, ".cursorrules");
      await writeFile(target, `${SECTION_MARKER_START}\nunfinished\n`);
      await expect(upsertMarkedSection(target, block)).rejects.toThrow("incomplete");
      expect(await readFile(target, "utf8")).toContain("unfinished");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("refuses duplicate marker pairs without changing the file", async () => {
    const directory = await mkdtemp(join(tmpdir(), "repomap-duplicate-"));
    try {
      const target = join(directory, ".cursorrules");
      const existing = `${block}\n\n${block}\n`;
      await writeFile(target, existing);
      await expect(upsertMarkedSection(target, block)).rejects.toThrow("duplicated");
      expect(await readFile(target, "utf8")).toBe(existing);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("builds a standard MCP stdio configuration for the active bridge session", () => {
    const config = JSON.parse(buildExternalMcpConfigJson({
      command: "C:\\Program Files\\Code\\Code.exe",
      serverPath: "C:\\extensions\\repomap\\mcp-server.js",
      workspaceRoot: "C:\\workspace",
      port: 52_345,
      token: "session-token",
    }));

    expect(config).toEqual({
      mcpServers: {
        "repomap-mcp": {
          command: "C:\\Program Files\\Code\\Code.exe",
          args: ["C:\\extensions\\repomap\\mcp-server.js", "--workspace", "C:\\workspace"],
          env: {
            ELECTRON_RUN_AS_NODE: "1",
            CHIZU_BRIDGE_HOST: "127.0.0.1",
            CHIZU_BRIDGE_PORT: "52345",
            CHIZU_BRIDGE_TOKEN: "session-token",
          },
        },
      },
    });
  });

  test("keeps legacy chizu tool identifiers in generated instructions", () => {
    expect(REPOMAP_INSTRUCTIONS).toContain("chizu_get_project_tree");
    expect(REPOMAP_INSTRUCTIONS).toContain("chizu_read_file_range");
    expect(REPOMAP_INSTRUCTIONS).toContain(SECTION_MARKER_START);
  });
});
