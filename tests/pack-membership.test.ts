import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';

const manifest = JSON.parse(readFileSync('extensions/pack/package.json', 'utf8'));
const englishReadme = readFileSync('extensions/pack/README.md', 'utf8');
const japaneseReadme = readFileSync('extensions/pack/README.ja.md', 'utf8');

describe('Copilot Chat Power Pack membership', () => {
  it('keeps Marketplace documentation aligned with extensionPack', () => {
    expect(manifest.extensionPack).toHaveLength(9);
    expect(manifest.extensionPack).not.toContain('ShunsukeF.zod-xray');
    expect(englishReadme).not.toContain('**ZOD-X-RAY**');
    expect(englishReadme).toContain('installs nine extensions');
    expect(japaneseReadme).not.toContain('| ZOD-X-RAY |');
    expect(japaneseReadme).toContain('9拡張');
  });
});
