import { readFile } from 'node:fs/promises';
import { describe, it } from 'vitest';
import { expect } from '../support/expect.js';
import { runTranscript } from '../../src/app/bootstrap.js';

describe('golden session', () => {
  it('produces a recap-ready transcript with stable command handling', async () => {
    const fixturePath = new URL('../fixtures/transcripts/solo-ruins-session.json', import.meta.url);
    const transcript = JSON.parse(await readFile(fixturePath, 'utf8')) as string[];
    const result = await runTranscript(transcript);

    expect(result.outputs[1]).toContain('initiative');
    expect(result.outputs.at(-1)).toContain('Checkpoint saved');
    expect(result.checkpoints).toContainEqual({
      id: expect.any(String),
      label: 'before-door'
    });
    expect(result.events.at(-1)?.kind).toBe('checkpoint_saved');
    expect(result.events.map((event) => event.kind)).toEqual(
      expect.arrayContaining(['rules_lookup', 'turn_processed', 'checkpoint_saved'])
    );
  });
});
