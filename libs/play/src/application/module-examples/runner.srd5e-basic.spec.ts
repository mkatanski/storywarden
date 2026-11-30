import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadModuleExampleEntries } from '@storywarden/game-systems';
import { runModuleExamples } from './runner';
import { inMemoryPlayContexts } from '../../testing/example-contexts';
import { REPO_SYSTEMS_ROOT, examplesRoot } from '@storywarden/game-systems/testing';

describe('srd5e-basic module', () => {
  it('loads and runs the srd5e-basic authoring-only YAML examples', async () => {
    const entries = loadModuleExampleEntries(examplesRoot);

    expect(entries.map((entry) => (entry.ok ? entry.value.id : entry.fileName)).sort()).toEqual([
      'channel_divinity_turn_undead',
      'cleric_guiding_bolt',
      'cleric_religion_check',
      'fighter_attack',
      'fighter_strength_save',
      'goblin_encounter',
      'short_rest_recovery',
      'undead_encounter'
    ]);
    expect(entries.every((entry) => entry.ok)).toBe(true);

    const examples = entries.flatMap((entry) => (entry.ok ? [entry.value] : []));
    const guidingBolt = examples.find((example) => example.id === 'cleric_guiding_bolt');
    const turnUndead = examples.find((example) => example.id === 'channel_divinity_turn_undead');

    expect(guidingBolt).toMatchObject({
      kind: 'resolution',
      request: {
        method: 'attack',
        payload: {
          profileId: 'spell_attack',
          actorSubject: { kind: 'character', id: 'elian_voss' },
          actor: { source: 'rolled' },
          opponentSubject: { kind: 'character', id: 'skeleton' }
        }
      }
    });
    expect(turnUndead).toMatchObject({
      kind: 'effect',
      request: {
        method: 'apply',
        payload: {
          characterId: 'skeleton',
          effectId: 'frightened',
          reasonCode: 'turn_undead_tracking_only'
        }
      }
    });

    const results = await runModuleExamples(
      { systemModuleId: 'srd5e-basic', systemModuleVersion: '1.0.0' },
      examples,
      inMemoryPlayContexts(REPO_SYSTEMS_ROOT)
    );

    expect(
      results.every((result) => result.ok),
      JSON.stringify(results, null, 2)
    ).toBe(true);
  });

  it('ships the Shrine Below Briarbridge as authoring proof material, not runtime data', () => {
    const proofPath = path.join(examplesRoot, 'the-shrine-below-briarbridge.md');
    const proof = fs.readFileSync(proofPath, 'utf8');

    expect(proof).toContain('authoring/proof material');
    expect(proof).toContain('not runtime campaign data');
  });
});
