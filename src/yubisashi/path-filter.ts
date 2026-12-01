const ignoredSegments = new Set([".git", ".next", "bin", "coverage", "dist", "node_modules", "obj", "out"]);

export function isIgnoredYubisashiPath(filePath: string): boolean {
  return filePath.split(/[\\/]+/).some((segment) => ignoredSegments.has(segment.toLowerCase()));
}
