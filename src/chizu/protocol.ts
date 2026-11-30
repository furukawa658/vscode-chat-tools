export interface BridgeRequest {
  id: string;
  token: string;
  method: "get_project_tree" | "get_symbol_tree" | "read_file_range" | "find_symbol_callers" | "analyze_diff_impact" | "check_architecture_health" | "get_symbol_type_context" | "replace_symbol_body" | "rename_symbol_safely" | "get_diagnostics";
  workspaceRoot: string;
  params: Record<string, unknown>;
}

export interface BridgeResponse {
  id: string;
  ok: boolean;
  result?: unknown;
  error?: string;
}

export function asString(value: unknown, name: string): string {
  if (typeof value !== "string" || value.length === 0) throw new Error(`${name} must be a non-empty string`);
  return value;
}

export function asInteger(value: unknown, name: string, minimum: number, maximum: number): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < minimum || value > maximum) {
    throw new Error(`${name} must be an integer from ${minimum} to ${maximum}`);
  }
  return value;
}
