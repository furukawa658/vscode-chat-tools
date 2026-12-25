import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { chatLifecycleChoices } from '../src/pack/launcher';

describe('Power Pack chat lifecycle launcher', () => {
  it('delegates to Tsugi, NightCap, and Ne without combining their responsibilities', () => {
    expect(chatLifecycleChoices.map((choice) => choice.command)).toEqual([
      'tsugi.handoff',
      'eien.start',
      'ne.analyze',
    ]);
    expect(chatLifecycleChoices[1].description).toStartWith('NightCap:');
    expect(new Set(chatLifecycleChoices.map((choice) => choice.extensionId)).size).toBe(3);
  });

  it('publishes the launcher entry point and command', () => {
    const manifest = JSON.parse(readFileSync('extensions/pack/package.json', 'utf8'));
    expect(manifest.main).toBe('./dist/extension.js');
    expect(manifest.contributes.commands).toContainEqual(expect.objectContaining({
      command: 'copilotChatTools.openChatLifecycle',
    }));
  });
});
