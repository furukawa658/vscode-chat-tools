import { createConnection, type Socket } from "node:net";
import { randomUUID } from "node:crypto";
import type { BridgeRequest, BridgeResponse } from "./protocol";

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

export class BridgeClient {
  private socket?: Socket;
  private buffer = "";
  private readonly pending = new Map<string, PendingRequest>();

  constructor(
    private readonly host: string,
    private readonly port: number,
    private readonly token: string,
    private readonly workspaceRoot: string,
  ) {}

  async request<T>(method: BridgeRequest["method"], params: Record<string, unknown>): Promise<T> {
    await this.connect();
    const id = randomUUID();
    return await new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`RepoMap MCP bridge request timed out: ${method}`));
      }, 15_000);
      this.pending.set(id, {
        resolve: (value) => resolve(value as T),
        reject,
        timer,
      });
      const request: BridgeRequest = { id, token: this.token, method, workspaceRoot: this.workspaceRoot, params };
      this.socket!.write(`${JSON.stringify(request)}\n`);
    });
  }

  close(): void {
    this.socket?.destroy();
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error("Chizu bridge closed"));
    }
    this.pending.clear();
  }

  private async connect(): Promise<void> {
    if (this.socket && !this.socket.destroyed) return;
    this.socket = await new Promise<Socket>((resolve, reject) => {
      const socket = createConnection({ host: this.host, port: this.port });
      socket.once("connect", () => resolve(socket));
      socket.once("error", reject);
    });
    this.socket.setEncoding("utf8");
    this.socket.on("data", (chunk: string) => this.onData(chunk));
    this.socket.on("close", () => {
      this.socket = undefined;
      for (const pending of this.pending.values()) {
        clearTimeout(pending.timer);
        pending.reject(new Error("RepoMap MCP bridge disconnected"));
      }
      this.pending.clear();
    });
  }

  private onData(chunk: string): void {
    this.buffer += chunk;
    let newline = this.buffer.indexOf("\n");
    while (newline >= 0) {
      const raw = this.buffer.slice(0, newline).trim();
      this.buffer = this.buffer.slice(newline + 1);
      if (raw) this.resolveResponse(raw);
      newline = this.buffer.indexOf("\n");
    }
  }

  private resolveResponse(raw: string): void {
    let response: BridgeResponse;
    try {
      response = JSON.parse(raw) as BridgeResponse;
    } catch {
      return;
    }
    const pending = this.pending.get(response.id);
    if (!pending) return;
    this.pending.delete(response.id);
    clearTimeout(pending.timer);
    if (!response.ok) {
      pending.reject(new Error(response.error ?? "RepoMap MCP bridge request failed"));
      return;
    }
    pending.resolve(response.result);
  }
}
