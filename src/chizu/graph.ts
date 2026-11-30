export interface RankedFile { filePath: string; score: number; incoming: number; outgoing: number }
export interface LayerRule { from: string; disallowTo: string[] }
export interface LayerViolation { from: string; to: string; rule: string }

export function resolveDependencyGraph(dependencies: Readonly<Record<string, string[]>>, knownFiles: readonly string[]): Map<string, Set<string>> {
  const files = new Set(knownFiles.map((file) => file.replaceAll("\\", "/")));
  const edges = new Map<string, Set<string>>();
  for (const [from, imports] of Object.entries(dependencies)) {
    const targets = new Set<string>();
    const directory = from.includes("/") ? from.slice(0, from.lastIndexOf("/")) : "";
    for (const rawImport of imports) {
      const raw = rawImport.replaceAll("\\", "/");
      const base = raw.startsWith(".")
        ? `${directory}/${raw}`.split("/").reduce<string[]>((parts, part) => {
            if (!part || part === ".") return parts;
            if (part === "..") parts.pop(); else parts.push(part);
            return parts;
          }, []).join("/")
        : raw;
      const candidates = [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}.jsx`, `${base}.py`, `${base}/index.ts`, `${base}/index.tsx`, `${base}/index.js`];
      const match = candidates.find((candidate) => files.has(candidate));
      if (match) targets.add(match);
    }
    edges.set(from, targets);
  }
  return edges;
}

function graphNodes(edges: ReadonlyMap<string, ReadonlySet<string>>): string[] {
  return [...new Set([...edges.keys(), ...[...edges.values()].flatMap((targets) => [...targets])])].sort();
}

export function rankGraph(edges: ReadonlyMap<string, ReadonlySet<string>>, iterations = 20): RankedFile[] {
  const all = graphNodes(edges);
  if (!all.length) return [];
  const damping = 0.85;
  let scores = new Map(all.map((node) => [node, 1 / all.length]));
  const incoming = new Map(all.map((node) => [node, 0]));
  for (const targets of edges.values()) for (const target of targets) incoming.set(target, (incoming.get(target) ?? 0) + 1);
  for (let iteration = 0; iteration < Math.max(1, iterations); iteration += 1) {
    const dangling = all.reduce((sum, node) => sum + ((edges.get(node)?.size ?? 0) === 0 ? (scores.get(node) ?? 0) : 0), 0);
    const next = new Map(all.map((node) => [node, (1 - damping) / all.length + damping * dangling / all.length]));
    for (const [source, targets] of edges) {
      if (!targets.size) continue;
      const contribution = damping * (scores.get(source) ?? 0) / targets.size;
      for (const target of targets) next.set(target, (next.get(target) ?? 0) + contribution);
    }
    scores = next;
  }
  return all.map((filePath) => ({ filePath, score: scores.get(filePath) ?? 0, incoming: incoming.get(filePath) ?? 0, outgoing: edges.get(filePath)?.size ?? 0 }))
    .sort((left, right) => right.score - left.score || right.incoming - left.incoming || left.filePath.localeCompare(right.filePath));
}

export function findDependencyCycles(edges: ReadonlyMap<string, ReadonlySet<string>>): string[][] {
  const all = graphNodes(edges);
  let index = 0;
  const indexes = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const cycles: string[][] = [];
  const visit = (node: string) => {
    indexes.set(node, index); low.set(node, index); index += 1; stack.push(node); onStack.add(node);
    for (const target of edges.get(node) ?? []) {
      if (!indexes.has(target)) { visit(target); low.set(node, Math.min(low.get(node)!, low.get(target)!)); }
      else if (onStack.has(target)) low.set(node, Math.min(low.get(node)!, indexes.get(target)!));
    }
    if (low.get(node) !== indexes.get(node)) return;
    const component: string[] = [];
    while (stack.length) { const current = stack.pop()!; onStack.delete(current); component.push(current); if (current === node) break; }
    component.sort();
    if (component.length > 1 || edges.get(component[0])?.has(component[0])) cycles.push(component);
  };
  for (const node of all) if (!indexes.has(node)) visit(node);
  return cycles.sort((left, right) => left[0].localeCompare(right[0]));
}

function matches(filePath: string, pattern: string): boolean {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replaceAll("**", "{{DOUBLE}}").replaceAll("*", "[^/]*").replaceAll("{{DOUBLE}}", ".*");
  return new RegExp(`^${escaped}$`).test(filePath);
}

export function analyzeArchitecture(edges: ReadonlyMap<string, ReadonlySet<string>>, rules: LayerRule[] = []) {
  const layerViolations: LayerViolation[] = [];
  for (const [from, targets] of edges) for (const to of targets) for (const rule of rules) {
    if (matches(from, rule.from) && rule.disallowTo.some((pattern) => matches(to, pattern))) layerViolations.push({ from, to, rule: rule.from });
  }
  layerViolations.sort((left, right) => left.from.localeCompare(right.from) || left.to.localeCompare(right.to));
  return { cycles: findDependencyCycles(edges), layerViolations, rankings: rankGraph(edges) };
}
