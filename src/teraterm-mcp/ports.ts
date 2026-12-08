import { execFile } from "node:child_process";

export interface SerialPort { port: string; comNumber: number }

export function parseSerialComm(output: string): SerialPort[] {
  const ports: SerialPort[] = [];
  for (const line of output.split(/\r?\n/)) {
    const match = /\bREG_SZ\s+(COM(\d+))\s*$/i.exec(line);
    if (match) ports.push({ port: match[1].toUpperCase(), comNumber: Number(match[2]) });
  }
  return ports.sort((a, b) => a.comNumber - b.comNumber);
}

export function listSerialPorts(): Promise<SerialPort[]> {
  return new Promise((resolve, reject) => {
    execFile("reg.exe", ["query", "HKLM\\HARDWARE\\DEVICEMAP\\SERIALCOMM"], { windowsHide: true, timeout: 10_000 }, (error, stdout) => {
      // reg.exe exits 1 when the key does not exist (no serial ports).
      if (error && !stdout) return (error as { code?: unknown }).code === 1 ? resolve([]) : reject(error);
      resolve(parseSerialComm(stdout));
    });
  });
}
