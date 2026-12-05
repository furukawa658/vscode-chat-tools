import { spawnSync } from "node:child_process";

const result = spawnSync("python", ["scripts/convert-ja-biz-lint-icon.py"], { stdio: "inherit" });
if (result.status !== 0) process.exit(result.status ?? 1);
