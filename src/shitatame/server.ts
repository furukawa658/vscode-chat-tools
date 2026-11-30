import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { basename, join, relative } from "node:path";
import { detectDrift, driftSummary, emptyDocument, extractFile, mergeDrift, renderIndexMarkdown, renderUnitMarkdown } from "./core";
import type { DriftItem, ExtractedUnit, SpecIrDocument } from "./types";

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const workspace = argument("--workspace") ?? process.cwd();
const irPath = join(workspace, ".shitatame", "spec-ir.json");
const docsDirectory = join(workspace, "docs", "basic-design");

async function walk(directory: string): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".git" || entry.name === "bin" || entry.name === "obj" || entry.name === "dist") continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await walk(path));
    else files.push(path);
  }
  return files;
}

async function loadIr(): Promise<SpecIrDocument> {
  try {
    const parsed = JSON.parse(await readFile(irPath, "utf8")) as SpecIrDocument;
    if (parsed.schemaVersion === "1.0.0" && parsed.units && Array.isArray(parsed.revisionHistory)) return parsed;
  } catch {
    return emptyDocument(basename(workspace));
  }
  return emptyDocument(basename(workspace));
}

async function scan(): Promise<ExtractedUnit[]> {
  const files = await walk(workspace);
  const units: ExtractedUnit[] = [];
  for (const file of files.filter((path) => /\.(cs|ts|tsx|sql)$/i.test(path))) {
    const code = await readFile(file, "utf8");
    units.push(...extractFile(relative(workspace, file).replaceAll("\\", "/"), code));
  }
  return units;
}

async function save(document: SpecIrDocument): Promise<void> {
  await mkdir(join(workspace, ".shitatame"), { recursive: true });
  await writeFile(irPath, `${JSON.stringify(document, null, 2)}\n`, "utf8");
}

async function apply(document: SpecIrDocument, drifts: DriftItem[]): Promise<SpecIrDocument> {
  let updated = document;
  const date = new Date().toISOString().slice(0, 10);
  for (const drift of drifts) {
    updated = mergeDrift(updated, drift);
    updated.revisionHistory = [{ date, unitId: drift.unitId, summary: driftSummary(drift) }, ...updated.revisionHistory];
  }
  await save(updated);
  return updated;
}

async function exportDocuments(document: SpecIrDocument, onlyUnitIds?: string[]): Promise<void> {
  await mkdir(docsDirectory, { recursive: true });
  const selected = new Set(onlyUnitIds);
  for (const unit of Object.values(document.units)) {
    if (onlyUnitIds && !selected.has(unit.unitId)) continue;
    const filePath = join(docsDirectory, `${unit.unitId}.md`);
    try {
      const existing = await readFile(filePath, "utf8");
      const purpose = existing.match(/<!-- shitatame:purpose:start -->([\s\S]*?)<!-- shitatame:purpose:end -->/)?.[1].trim();
      const notes = existing.match(/<!-- shitatame:notes:start -->([\s\S]*?)<!-- shitatame:notes:end -->/)?.[1].trim();
      unit.narrative.businessPurpose = purpose ?? unit.narrative.businessPurpose;
      unit.narrative.operationalNotes = notes ?? unit.narrative.operationalNotes;
    } catch {
      // New documents have no existing narrative to preserve.
    }
    await writeFile(filePath, renderUnitMarkdown(unit, document.revisionHistory.filter((entry) => entry.unitId === unit.unitId)), "utf8");
  }
  await writeFile(join(docsDirectory, "INDEX.md"), renderIndexMarkdown(document), "utf8");
  await writeFile(join(docsDirectory, "shitatame-delivery-bundle.json"), `${JSON.stringify(document, null, 2)}\n`, "utf8");
}

const server = new Server({ name: "shitatame", version: "0.1.0" }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    { name: "check_design_drift", description: "Check source code against the Shitatame basic-design baseline.", inputSchema: { type: "object", properties: {} } },
    { name: "sync_design_drift", description: "Synchronize all detected design drift or one specified unit into Markdown.", inputSchema: { type: "object", properties: { unitId: { type: "string" } } } },
    { name: "export_full_design", description: "Resolve all drift and export the complete basic-design bundle.", inputSchema: { type: "object", properties: {} } },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const baseline = await loadIr();
  const drifts = detectDrift(baseline, await scan(), { fullScan: true });
  if (request.params.name === "check_design_drift") {
    return { content: [{ type: "text", text: JSON.stringify(drifts, null, 2) }] };
  }
  if (request.params.name === "sync_design_drift") {
    const unitId = typeof request.params.arguments?.unitId === "string" ? request.params.arguments.unitId : undefined;
    const targets = unitId ? drifts.filter((drift) => drift.unitId === unitId) : drifts;
    const updated = await apply(baseline, targets);
    await exportDocuments(updated, targets.map((drift) => drift.unitId));
    return { content: [{ type: "text", text: `Synchronized ${targets.length} design unit(s).` }] };
  }
  if (request.params.name === "export_full_design") {
    const updated = await apply(baseline, drifts);
    await exportDocuments(updated);
    return { content: [{ type: "text", text: `Exported ${Object.keys(updated.units).length} design unit(s).` }] };
  }
  throw new Error(`Unknown tool: ${request.params.name}`);
});

async function main(): Promise<void> {
  await server.connect(new StdioServerTransport());
}

void main().catch((error) => {
  console.error("Shitatame MCP failed to start", error);
  process.exitCode = 1;
});
