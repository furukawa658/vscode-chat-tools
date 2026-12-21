import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

export const SECTION_MARKER_START = "<!-- repomap-mcp:instructions:start -->";
export const SECTION_MARKER_END = "<!-- repomap-mcp:instructions:end -->";

export const REPOMAP_INSTRUCTIONS = [
  SECTION_MARKER_START,
  "## Codebase Navigation with RepoMap MCP",
  "- Before reading full files or editing code, inspect `chizu://workspace/map` or call `chizu_get_project_tree`.",
  "- Use `chizu_get_symbol_tree` and `chizu_read_file_range` for the smallest relevant symbol ranges.",
  "- Before changing shared symbols, call `chizu_find_symbol_callers` or `chizu_analyze_diff_impact`.",
  "- Preview `chizu_replace_symbol_body` or `chizu_rename_symbol_safely` before requesting `apply: true`.",
  SECTION_MARKER_END,
].join("\n");

export type UpsertResult = "created" | "appended" | "updated";

export interface ExternalMcpConnection {
  command: string;
  serverPath: string;
  workspaceRoot: string;
  port: number;
  token: string;
}

export async function upsertMarkedSection(filePath: string, section = REPOMAP_INSTRUCTIONS): Promise<UpsertResult> {
  let existing: string;
  try {
    existing = await readFile(filePath, "utf8");
  } catch (error: unknown) {
    if (!isMissingFile(error)) throw error;
    await mkdir(dirname(filePath), { recursive: true });
    await writeFile(filePath, `${section}\n`, "utf8");
    return "created";
  }

  const start = existing.indexOf(SECTION_MARKER_START);
  const end = existing.indexOf(SECTION_MARKER_END);
  if ((start >= 0) !== (end >= 0)) {
    throw new Error("RepoMap instruction markers are incomplete; fix or remove the existing marker pair manually.");
  }
  if (start >= 0 && end < start) {
    throw new Error("RepoMap instruction markers are out of order; fix or remove them manually.");
  }
  if (start >= 0 && (existing.indexOf(SECTION_MARKER_START, start + SECTION_MARKER_START.length) >= 0
      || existing.indexOf(SECTION_MARKER_END, end + SECTION_MARKER_END.length) >= 0)) {
    throw new Error("RepoMap instruction markers are duplicated; remove duplicate sections manually.");
  }

  if (start >= 0) {
    const updated = `${existing.slice(0, start)}${section}${existing.slice(end + SECTION_MARKER_END.length)}`;
    await writeFile(filePath, updated, "utf8");
    return "updated";
  }

  const separator = existing.length === 0 || /\n\s*$/.test(existing) ? "\n" : "\n\n";
  await writeFile(filePath, `${existing}${separator}${section}\n`, "utf8");
  return "appended";
}

export function buildExternalMcpConfigJson(connection: ExternalMcpConnection): string {
  return JSON.stringify({
    mcpServers: {
      "repomap-mcp": {
        command: connection.command,
        args: [connection.serverPath, "--workspace", connection.workspaceRoot],
        env: {
          ELECTRON_RUN_AS_NODE: "1",
          CHIZU_BRIDGE_HOST: "127.0.0.1",
          CHIZU_BRIDGE_PORT: String(connection.port),
          CHIZU_BRIDGE_TOKEN: connection.token,
        },
      },
    },
  }, null, 2);
}

function isMissingFile(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}
