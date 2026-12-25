import { closeSync, fstatSync, openSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { policySchema, type IssueReadinessPolicy } from "./types";

const MAX_POLICY_BYTES = 256 * 1024;

export interface ProjectPolicy {
  policy: IssueReadinessPolicy;
  warning?: string;
}

/** 不正な設定は既定値（厳しい側）に戻して理由を返す */
export function loadProjectPolicy(root: string): ProjectPolicy {
  const file = join(root, ".agent-guardians.json");
  let text: string;
  try {
    const descriptor = openSync(file, "r");
    try {
      const info = fstatSync(descriptor);
      if (!info.isFile() || info.size > MAX_POLICY_BYTES) return { policy: {}, warning: ".agent-guardians.json is not a regular file under 256 KB; default policy applied." };
      text = readFileSync(descriptor, "utf8");
    } finally {
      closeSync(descriptor);
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { policy: {} };
    return { policy: {}, warning: ".agent-guardians.json could not be read; default policy applied." };
  }
  try {
    const section = (JSON.parse(text.replace(/^\uFEFF/, "")) as { issueReadiness?: unknown }).issueReadiness;
    if (section === undefined) return { policy: {} };
    const parsed = policySchema.safeParse(section);
    if (parsed.success) return { policy: parsed.data };
    return { policy: {}, warning: `Invalid issueReadiness policy (${parsed.error.issues.map((issue) => issue.path.join(".") || "root").join(", ")}); default policy applied.` };
  } catch {
    return { policy: {}, warning: ".agent-guardians.json is not valid JSON; default policy applied." };
  }
}
