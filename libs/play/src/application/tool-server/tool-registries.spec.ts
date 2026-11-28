import { afterEach, describe, it, vi } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { CheckpointService } from '@storywarden/campaigns';
import {
  CharacterRepository,
  EffectStateService,
  RuntimeSubjectEffectRepository
} from '@storywarden/characters';
import {
  closeSessionFixtures,
  createSessionFixture,
  fixtureSession
} from '../../testing/session-runtime-fixture';
import { ToolRegistries } from './tool-registries';

afterEach(closeSessionFixtures);

describe('ToolRegistries', () => {
  it("saves the session's checkpoints through the save_checkpoint tool", async () => {
    const fixture = await createSessionFixture();
    const { app } = fixture;
    const save = vi.spyOn(app.get(CheckpointService), 'save');
    const session = fixtureSession(fixture);
    const registry = app.get(ToolRegistries).create({ turnContextAvailable: true });

    await expect(
      registry.forSession(session).execute('save_checkpoint', { label: 'camp' })
    ).resolves.toEqual({ checkpointId: expect.any(String) });
    expect(save).toHaveBeenCalledWith(session, 'camp');
  });

  it('expires elapsed-time effects only on scoped characters when time advances', async () => {
    // reference-adventure@0.1.0 defines signal_mark, an effect that lasts 30 elapsed minutes.
    const fixture = await createSessionFixture('reference-adventure', '0.1.0');
    const { app, campaign, campaignId, turn } = fixture;
    const characters = app.get<CharacterRepository>(CharacterRepository);
    const effects = app.get<RuntimeSubjectEffectRepository>(RuntimeSubjectEffectRepository);
    const seedMarkedCharacter = (id: string, systemModuleVersion: string) => {
      characters.upsert({
        id,
        campaignId,
        systemModuleId: 'reference-adventure',
        systemModuleVersion,
        kind: 'player',
        sheetVersion: 1,
        moduleSheet: {}
      });
      app.get(EffectStateService).applyEffect(campaign, {
        subject: { kind: 'character', id },
        effectId: 'signal_mark',
        reasonCode: 'test_setup'
      });
    };
    const activeEffectCount = (id: string) =>
      effects.listActiveBySubject({ kind: 'character', id }).length;

    seedMarkedCharacter('pc-current', '0.1.0');
    seedMarkedCharacter('pc-old', '0.0.9');

    const registry = app
      .get(ToolRegistries)
      .create({ turnContextAvailable: true })
      .forSession(fixtureSession(fixture, () => ({ turnId: turn.id, policyVersionId: 1 })));

    await registry.execute('advance_time', { unit: 'minute', amount: 30 });

    expect(activeEffectCount('pc-current')).toBe(0);
    expect(activeEffectCount('pc-old')).toBe(1);
  });
});
