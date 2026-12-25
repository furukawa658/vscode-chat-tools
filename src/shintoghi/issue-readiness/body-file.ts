import { closeSync, existsSync, fstatSync, lstatSync, openSync, readFileSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { MAX_BODY_BYTES } from "./types";

export function findRepositoryRoot(start: string): string {
  let current = resolve(start);
  for (;;) {
    if (existsSync(join(current, ".git"))) return current;
    const parent = dirname(current);
    if (parent === current) return resolve(start);
    current = parent;
  }
}

export function isInside(root: string, target: string): boolean {
  const path = relative(root, target);
  return path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}

export type BodyFile = { text: string } | { error: string };

export function readBodyFile(root: string, cwd: string, path: string): BodyFile {
  const target = resolve(cwd, path);
  try {
    if (lstatSync(target).isSymbolicLink()) return { error: "The body file is a symbolic link." };
    const real = realpathSync.native(target);
    if (!isInside(realpathSync.native(root), real)) return { error: "The body file is outside the repository." };
    const descriptor = openSync(real, "r");
    try {
      const info = fstatSync(descriptor);
      if (!info.isFile()) return { error: "The body file is not a regular file." };
      if (info.size > MAX_BODY_BYTES) return { error: "The body file exceeds 2 MB." };
      return { text: readFileSync(descriptor, "utf8") };
    } finally {
      closeSync(descriptor);
    }
  } catch (error) {
    return { error: (error as NodeJS.ErrnoException).code === "ENOENT" ? "The body file does not exist." : "The body file could not be read." };
  }
}
