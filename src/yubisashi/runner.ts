import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join, isAbsolute } from "node:path";

export interface FocusedTestRequest {
  workspaceRoot: string;
  testFile: string;
  testName: string;
}

export interface FocusedDotnetTestRequest {
  workspaceRoot: string;
  projectFile: string;
  testName: string;
}

export interface FocusedTestResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  command: string;
  args: string[];
}

function isCrossPlatformAbsolute(value: string): boolean {
  return isAbsolute(value) || /^[A-Za-z]:[\\/]/.test(value) || /^\\\\/.test(value);
}

export function focusedVitestCommand(request: FocusedTestRequest): { command: string; args: string[] } {
  if (!request.testFile || !request.testName.trim()) throw new Error("Both testFile and testName are required.");
  if (isCrossPlatformAbsolute(request.testFile)) throw new Error("testFile must be workspace-relative.");
  if (request.testFile.includes("..")) throw new Error("testFile must stay inside the workspace.");
  const command = process.platform === "win32"
    ? join(request.workspaceRoot, "node_modules", ".bin", "vitest.cmd")
    : join(request.workspaceRoot, "node_modules", ".bin", "vitest");
  return { command, args: ["run", request.testFile, "-t", request.testName] };
}

export function focusedDotnetCommand(request: FocusedDotnetTestRequest): { command: string; args: string[] } {
  if (!request.projectFile || !request.testName.trim()) throw new Error("Both projectFile and testName are required.");
  if (isCrossPlatformAbsolute(request.projectFile) || request.projectFile.includes("..")) throw new Error("projectFile must stay inside the workspace.");
  return { command: process.platform === "win32" ? "dotnet.exe" : "dotnet", args: ["test", request.projectFile, "--filter", `FullyQualifiedName~${request.testName}`, "--no-restore"] };
}

async function runFocused(command: string, args: string[], cwd: string): Promise<FocusedTestResult> {
  return await new Promise((resolve, reject) => {
    execFile(command, args, { cwd, windowsHide: true, timeout: 120_000, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error && (typeof error !== "object" || !("code" in error) || typeof error.code !== "number")) { reject(error); return; }
      resolve({ exitCode: typeof error === "object" && error && "code" in error && typeof error.code === "number" ? error.code : 0, stdout, stderr, command, args });
    });
  });
}

export async function runFocusedVitest(request: FocusedTestRequest): Promise<FocusedTestResult> {
  const { command, args } = focusedVitestCommand(request);
  if (!existsSync(command)) throw new Error(`Vitest is not installed at ${command}. No test was run.`);
  return runFocused(command, args, request.workspaceRoot);
}

export async function runFocusedDotnetTest(request: FocusedDotnetTestRequest): Promise<FocusedTestResult> {
  const { command, args } = focusedDotnetCommand(request);
  return runFocused(command, args, request.workspaceRoot);
}
