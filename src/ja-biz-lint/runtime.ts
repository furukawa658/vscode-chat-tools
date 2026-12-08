export function binaryFileName(platform = process.platform, arch = process.arch): string {
  const platformName = platform === "win32" ? "win32" : platform === "darwin" ? "darwin" : "linux";
  const suffix = platform === "win32" ? ".exe" : "";
  return `ja-biz-lint-${platformName}-${arch}${suffix}`;
}
