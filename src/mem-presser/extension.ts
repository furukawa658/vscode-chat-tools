import * as vscode from "vscode";
import { existsSync } from "node:fs";
import { binaryPath, type MemoryResult, runMemoryOperation } from "./runtime";
interface MempressorConfiguration { enabled: boolean; scope: MemoryResult["scope"]; pollingIntervalSeconds: number; autoCompressThresholdMb: number; trimOnWindowBlur: boolean; blurDelaySeconds: number; cooldownSeconds: number; showNotifications: boolean; }
type Trigger = "manual" | "threshold" | "windowBlur";
function configuration(): MempressorConfiguration { const value = vscode.workspace.getConfiguration("mempressor"); return { enabled: value.get<boolean>("enabled", true), scope: value.get<MemoryResult["scope"]>("scope", "currentWindow"), pollingIntervalSeconds: Math.max(5, value.get<number>("pollingIntervalSeconds", 15)), autoCompressThresholdMb: Math.max(0, value.get<number>("autoCompressThresholdMb", 0)), trimOnWindowBlur: value.get<boolean>("trimOnWindowBlur", false), blurDelaySeconds: Math.max(1, value.get<number>("blurDelaySeconds", 3)), cooldownSeconds: Math.max(10, value.get<number>("cooldownSeconds", 300)), showNotifications: value.get<boolean>("showNotifications", true) }; }
function bytesToMb(bytes: number): number { return Math.round(bytes / 1024 / 1024); }
function resultSummary(result: MemoryResult): string { const after = bytesToMb(result.afterWorkingSetBytes).toLocaleString(); return result.operation === "status" ? `${after} MB` : `${after} MB, ${bytesToMb(result.reclaimedBytes).toLocaleString()} MB reclaimed`; }

export function activate(context: vscode.ExtensionContext): void {
  const extensionRoot = context.extensionUri.fsPath;
  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 95);
  const output = vscode.window.createOutputChannel("Mempressor");
  statusBar.command = "mempressor.compress"; statusBar.text = "$(pulse) Mempressor"; statusBar.tooltip = "Mempressor: click to compress the current VS Code window's working set";
  let timer: NodeJS.Timeout | undefined; let blurTimer: NodeJS.Timeout | undefined; let operationInFlight = false; let lastAutomaticCompression = 0; let latestResult: MemoryResult | undefined; let latestError: string | undefined;
  const nativeBinary = binaryPath(extensionRoot); const supported = process.platform === "win32" && Boolean(nativeBinary && existsSync(nativeBinary));
  const logResult = (result: MemoryResult): void => { latestResult = result; latestError = undefined; output.appendLine(`[${new Date().toISOString()}] ${result.operation} ${JSON.stringify(result)}`); };
  const displayError = (error: unknown): void => { latestError = error instanceof Error ? error.message : String(error); statusBar.text = "$(warning) Mempressor error"; statusBar.tooltip = latestError; output.appendLine(`[${new Date().toISOString()}] ERROR ${latestError}`); };
  const refreshStatus = async (): Promise<MemoryResult | undefined> => {
    const config = configuration(); if (!supported || !config.enabled || operationInFlight) return undefined; operationInFlight = true;
    try { const result = await runMemoryOperation(extensionRoot, "status", config.scope); logResult(result); statusBar.text = `$(pulse) ${bytesToMb(result.afterWorkingSetBytes).toLocaleString()} MB`; const threshold = config.autoCompressThresholdMb; statusBar.backgroundColor = threshold > 0 && bytesToMb(result.afterWorkingSetBytes) >= threshold * 0.85 ? new vscode.ThemeColor("statusBarItem.warningBackground") : undefined; statusBar.tooltip = `Mempressor: ${resultSummary(result)}\nScope: ${result.scope}\nProcesses: ${result.successfulCount}/${result.processCount}\nClick to compress.`; return result; }
    catch (error) { displayError(error); return undefined; } finally { operationInFlight = false; }
  };
  const compress = async (trigger: Trigger): Promise<MemoryResult | undefined> => {
    const config = configuration(); if (!supported || !config.enabled) return undefined;
    if (operationInFlight) { if (trigger === "manual") void vscode.window.showInformationMessage("Mempressor is already running. Please wait."); return undefined; }
    if (trigger !== "manual" && Date.now() - lastAutomaticCompression < config.cooldownSeconds * 1000) { output.appendLine(`[${new Date().toISOString()}] Skipped ${trigger}: automatic compression cooldown is active.`); return undefined; }
    operationInFlight = true; statusBar.text = "$(sync~spin) Pressing...";
    try { const result = await runMemoryOperation(extensionRoot, "trim", config.scope); logResult(result); if (trigger !== "manual") lastAutomaticCompression = Date.now(); statusBar.text = `$(pulse) ${bytesToMb(result.afterWorkingSetBytes).toLocaleString()} MB`; statusBar.backgroundColor = undefined; const message = `Mempressor: ${bytesToMb(result.beforeWorkingSetBytes).toLocaleString()} MB -> ${resultSummary(result)}`; if (result.deniedCount > 0) { if (trigger === "manual" || config.showNotifications) void vscode.window.showWarningMessage(`${message}. Access denied for ${result.deniedCount} process(es).`); } else if (trigger === "manual" || config.showNotifications) void vscode.window.setStatusBarMessage(`$(check) ${message}`, 4_000); return result; }
    catch (error) { displayError(error); if (trigger === "manual" || config.showNotifications) void vscode.window.showErrorMessage(`Mempressor: ${latestError ?? "Compression failed."}`); return undefined; }
    finally { operationInFlight = false; }
  };
  const poll = async (): Promise<void> => { const result = await refreshStatus(); const config = configuration(); if (result && config.autoCompressThresholdMb > 0 && bytesToMb(result.afterWorkingSetBytes) >= config.autoCompressThresholdMb) await compress("threshold"); };
  const restartPolling = (): void => { if (timer) clearInterval(timer); if (!supported || !configuration().enabled) return; timer = setInterval(() => { void poll(); }, configuration().pollingIntervalSeconds * 1000); };
  const unavailableReason = process.platform !== "win32" ? "Mempressor is available on Windows only." : "Mempressor's native binary is missing. Reinstall the extension.";
  if (!supported) { statusBar.text = "$(warning) Mempressor unavailable"; statusBar.tooltip = unavailableReason; statusBar.show(); } else if (configuration().enabled) { statusBar.show(); void poll(); restartPolling(); } else { statusBar.text = "$(circle-slash) Mempressor off"; statusBar.show(); }
  context.subscriptions.push(statusBar, output,
    vscode.commands.registerCommand("mempressor.compress", async () => { if (!supported) { void vscode.window.showInformationMessage(unavailableReason); return; } if (!configuration().enabled) { void vscode.window.showInformationMessage("Mempressor is disabled in settings."); return; } await compress("manual"); }),
    vscode.commands.registerCommand("mempressor.refresh", async () => { if (!supported) return void vscode.window.showInformationMessage(unavailableReason); if (!configuration().enabled) return void vscode.window.showInformationMessage("Mempressor is disabled in settings."); await refreshStatus(); }),
    vscode.commands.registerCommand("mempressor.showStatus", async () => { if (latestError) { void vscode.window.showErrorMessage(`Mempressor: ${latestError}`); return; } if (!latestResult) { void vscode.window.showInformationMessage("Mempressor has no result yet."); return; } output.show(true); }),
    vscode.window.onDidChangeWindowState((state) => { if (blurTimer) clearTimeout(blurTimer); const config = configuration(); if (state.focused || !config.trimOnWindowBlur || !supported || !config.enabled) return; blurTimer = setTimeout(() => { if (!vscode.window.state.focused && configuration().trimOnWindowBlur && configuration().enabled) void compress("windowBlur"); }, config.blurDelaySeconds * 1000); }),
    vscode.workspace.onDidChangeConfiguration((event) => { if (!event.affectsConfiguration("mempressor")) return; const config = configuration(); statusBar.text = config.enabled ? "$(pulse) Mempressor" : "$(circle-slash) Mempressor off"; restartPolling(); if (config.enabled) void poll(); }),
    new vscode.Disposable(() => { if (timer) clearInterval(timer); if (blurTimer) clearTimeout(blurTimer); }));
}
export function deactivate(): void {}

