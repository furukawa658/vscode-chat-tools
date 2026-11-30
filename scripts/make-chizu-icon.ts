import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";

const extensionRoot = join(import.meta.dir, "..", "extensions", "chizu");
const svg = readFileSync(join(extensionRoot, "icon.svg"));
const png = new Resvg(svg).render().asPng();
writeFileSync(join(extensionRoot, "icon.png"), png);
console.log(`wrote ${png.length} bytes to extensions/chizu/icon.png`);
