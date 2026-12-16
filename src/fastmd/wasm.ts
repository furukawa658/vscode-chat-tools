import { readFile } from "node:fs/promises";
import { join } from "node:path";

interface FastmdExports extends WebAssembly.Exports {
  memory: WebAssembly.Memory;
  fastmd_alloc(length: number): number;
  fastmd_free(pointer: number, length: number): void;
  fastmd_markdown_to_json(pointer: number, length: number): bigint;
  fastmd_json_to_markdown(pointer: number, length: number): bigint;
  fastmd_session_diffs(pointer: number, length: number): bigint;
}

export interface SessionBlockDiff {
  blockIndex: number;
  status: "modified" | "added" | "moved" | "normalized";
  startLine: number;
  endLine: number;
  beforeMarkdown: string;
  afterMarkdown: string;
  baselineBlockIndex: number | null;
}

export interface FastmdBlock {
  type: string;
  startLine?: number;
  endLine?: number;
  [key: string]: unknown;
}

export class FastmdCore {
  private constructor(private readonly exports: FastmdExports) {}

  static async load(extensionPath: string): Promise<FastmdCore> {
    const bytes = await readFile(join(extensionPath, "dist", "wasm", "fastmd_core.wasm"));
    const instantiated = await WebAssembly.instantiate(bytes, {});
    return new FastmdCore(instantiated.instance.exports as FastmdExports);
  }

  markdownToBlocks(markdown: string): FastmdBlock[] {
    const result = this.call(this.exports.fastmd_markdown_to_json, markdown);
    return JSON.parse(result) as FastmdBlock[];
  }

  blocksToMarkdown(blocks: FastmdBlock[]): string {
    return this.call(this.exports.fastmd_json_to_markdown, JSON.stringify(blocks));
  }

  sessionDiffs(baselineMarkdown: string, currentMarkdown: string): SessionBlockDiff[] {
    const request = JSON.stringify({ baselineMarkdown, currentMarkdown });
    return JSON.parse(this.call(this.exports.fastmd_session_diffs, request)) as SessionBlockDiff[];
  }

  private call(functionToCall: (pointer: number, length: number) => bigint, input: string): string {
    const bytes = new TextEncoder().encode(input);
    const pointer = this.exports.fastmd_alloc(bytes.length);
    new Uint8Array(this.exports.memory.buffer, pointer, bytes.length).set(bytes);
    let outputPointer = 0;
    let outputLength = 0;
    try {
      const packed = functionToCall.call(this.exports, pointer, bytes.length);
      outputPointer = Number(packed >> 32n);
      outputLength = Number(packed & 0xffff_ffffn);
      return new TextDecoder().decode(new Uint8Array(this.exports.memory.buffer, outputPointer, outputLength));
    } finally {
      this.exports.fastmd_free(pointer, bytes.length);
      if (outputPointer !== 0) this.exports.fastmd_free(outputPointer, outputLength);
    }
  }
}
