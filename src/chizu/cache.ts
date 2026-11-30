import type { AstExtraction } from "./ast";

export interface AstExtractor {
  extract(filePath: string, source: string): Promise<AstExtraction>;
}

interface CacheEntry {
  stamp: string;
  result: AstExtraction;
}

export class AstCache {
  private readonly entries = new Map<string, CacheEntry>();

  constructor(private readonly extractor: AstExtractor) {}

  async get(filePath: string, stamp: string, source = stamp): Promise<AstExtraction> {
    const cached = this.entries.get(filePath);
    if (cached?.stamp === stamp) return cached.result;
    const result = await this.extractor.extract(filePath, source);
    this.entries.set(filePath, { stamp, result });
    return result;
  }

  invalidate(filePath: string): void {
    this.entries.delete(filePath);
  }

  clear(): void {
    this.entries.clear();
  }

  get size(): number {
    return this.entries.size;
  }
}
