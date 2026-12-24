import { afterEach, describe, expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe("Shitatame MCP stdio server", () => {
  test("exports AST-derived design documents to the configured directory", async () => {
    const workspace = mkdtempSync(join(tmpdir(), "shitatame-mcp-"));
    directories.push(workspace);
    mkdirSync(join(workspace, "src"), { recursive: true });
    writeFileSync(join(workspace, "src", "OrderDto.cs"), "public sealed class OrderDto { public string Name { get; set; } }", "utf8");
    writeFileSync(join(workspace, "src", "OrderValidator.cs"), "public sealed class OrderValidator : AbstractValidator<OrderDto> { public OrderValidator() { RuleFor(x => x.Name).NotEmpty().MaximumLength(50); } }", "utf8");

    const extensionRoot = join(import.meta.dir, "..", "extensions", "shitatame");
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [
        join(extensionRoot, "dist", "mcp-server.js"),
        "--workspace", workspace,
        "--parser-root", join(extensionRoot, "dist", "parsers"),
        "--docs-directory", "spec/custom-design",
      ],
      cwd: workspace,
      env: process.env as Record<string, string>,
      stderr: "pipe",
    });
    const client = new Client({ name: "shitatame-test", version: "1.0.0" });

    try {
      await client.connect(transport);
      const tools = await client.listTools();
      expect(tools.tools.map((tool) => tool.name).sort()).toEqual([
        "check_design_drift",
        "export_full_design",
        "render_design_drift_report",
        "sync_design_drift",
      ]);
      const report = await client.callTool({ name: "render_design_drift_report", arguments: {} });
      expect(report.content[0]).toMatchObject({ type: "text" });
      expect((report.content[0] as { text: string }).text).toContain("## CodeSpec Sync: Design Drift");
      await client.callTool({ name: "export_full_design", arguments: {} });

      const specRoot = join(workspace, "spec", "custom-design");
      expect(existsSync(join(specRoot, "SCREEN-OrderDto.md"))).toBe(true);
      expect(existsSync(join(specRoot, "INDEX.md"))).toBe(true);
      expect(existsSync(join(specRoot, "shitatame-delivery-bundle.json"))).toBe(true);
      const markdown = readFileSync(join(specRoot, "SCREEN-OrderDto.md"), "utf8");
      expect(markdown).toContain("| `Name` |  | `string` | Yes | maxLength=50 |");
      const baseline = JSON.parse(readFileSync(join(workspace, ".shitatame", "spec-ir.json"), "utf8")) as { units: Record<string, { sourceFiles: string[] }> };
      expect(baseline.units["SCREEN-OrderDto"].sourceFiles).toEqual(["src/OrderDto.cs", "src/OrderValidator.cs"]);
    } finally {
      await client.close();
    }
  }, 30_000);

  test("preserves invalid IR before recreating the baseline", async () => {
    const workspace = mkdtempSync(join(tmpdir(), "shitatame-invalid-ir-"));
    directories.push(workspace);
    mkdirSync(join(workspace, ".shitatame"), { recursive: true });
    writeFileSync(join(workspace, ".shitatame", "spec-ir.json"), "{invalid", "utf8");

    const extensionRoot = join(import.meta.dir, "..", "extensions", "shitatame");
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [join(extensionRoot, "dist", "mcp-server.js"), "--workspace", workspace, "--parser-root", join(extensionRoot, "dist", "parsers")],
      cwd: workspace,
      env: process.env as Record<string, string>,
      stderr: "pipe",
    });
    const client = new Client({ name: "shitatame-invalid-ir-test", version: "1.0.0" });
    try {
      await client.connect(transport);
      await client.callTool({ name: "export_full_design", arguments: {} });
      expect(readFileSync(join(workspace, ".shitatame", "spec-ir.json.invalid"), "utf8")).toBe("{invalid");
      expect(() => JSON.parse(readFileSync(join(workspace, ".shitatame", "spec-ir.json"), "utf8"))).not.toThrow();
    } finally {
      await client.close();
    }
  }, 30_000);

  test("writes a tombstone when an existing unit is deleted", async () => {
    const workspace = mkdtempSync(join(tmpdir(), "shitatame-mcp-delete-"));
    directories.push(workspace);
    mkdirSync(join(workspace, "src"), { recursive: true });
    const source = join(workspace, "src", "OrderDto.cs");
    writeFileSync(source, "public sealed class OrderDto { public string Name { get; set; } }", "utf8");

    const extensionRoot = join(import.meta.dir, "..", "extensions", "shitatame");
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [join(extensionRoot, "dist", "mcp-server.js"), "--workspace", workspace, "--parser-root", join(extensionRoot, "dist", "parsers")],
      cwd: workspace,
      env: process.env as Record<string, string>,
      stderr: "pipe",
    });
    const client = new Client({ name: "shitatame-delete-test", version: "1.0.0" });

    try {
      await client.connect(transport);
      await client.callTool({ name: "export_full_design", arguments: {} });
      writeFileSync(source, "public sealed class Helper { public int Value { get; set; } }", "utf8");
      await client.callTool({ name: "sync_design_drift", arguments: { unitId: "SCREEN-OrderDto" } });
      const tombstone = readFileSync(join(workspace, "docs", "basic-design", "SCREEN-OrderDto.md"), "utf8");
      expect(tombstone).toContain("# Removed: OrderDto (SCREEN-OrderDto)");
    } finally {
      await client.close();
    }
  }, 30_000);
});
