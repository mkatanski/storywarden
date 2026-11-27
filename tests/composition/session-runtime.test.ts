import { afterEach, describe, it, vi } from 'vitest';
import { expect } from '../support/expect.js';
import { createSessionRuntime } from '#composition/session-runtime.js';
import {
  closeSessionFixtures,
  createSessionFixture,
  sessionInput
} from '../support/session-runtime-fixture.js';

afterEach(closeSessionFixtures);

describe('createSessionRuntime', () => {
  it("hands the session's checkpoint saving to the save_checkpoint tool", async () => {
    const { campaignRuntime } = await createSessionFixture();
    const saveCheckpoint = vi.fn(() => Promise.resolve('checkpoint-1'));
    const { registry } = createSessionRuntime(
      campaignRuntime,
      sessionInput({ saveCheckpoint })
    ).tools;

    await expect(registry.execute('save_checkpoint', { label: 'camp' })).resolves.toEqual({
      checkpointId: 'checkpoint-1'
    });
    expect(saveCheckpoint).toHaveBeenCalledWith('camp');
  });

  it('lists record_narrative_influence only with a turn context', async () => {
    const { campaignRuntime } = await createSessionFixture();
    const toolNames = (turnContextAvailable: boolean) =>
      createSessionRuntime(
        campaignRuntime,
        sessionInput({ turnContextAvailable })
      ).tools.registry.tools.map((tool) => tool.name);

    expect(toolNames(true)).toContain('record_narrative_influence');
    expect(toolNames(false)).not.toContain('record_narrative_influence');
    expect(toolNames(false)).toHaveLength(toolNames(true).length - 1);
  });

  it('expires elapsed-time effects only on scoped characters when time advances', async () => {
    // reference-adventure@0.1.0 defines signal_mark, an effect that lasts 30 elapsed minutes.
    const { storage, campaignId, turn, campaignRuntime } = await createSessionFixture(
      'reference-adventure',
      '0.1.0'
    );
    const seedMarkedCharacter = (id: string, systemModuleVersion: string) => {
      storage.actors.characters.upsert({
        id,
        campaignId,
        systemModuleId: 'reference-adventure',
        systemModuleVersion,
        kind: 'player',
        sheetVersion: 1,
        moduleSheet: {}
      });
      campaignRuntime.actors.effectStateService.applyEffect({
        subject: { kind: 'character', id },
        effectId: 'signal_mark',
        reasonCode: 'test_setup'
      });
    };
    const activeEffectCount = (id: string) =>
      storage.actors.runtimeSubjectEffects.listActiveBySubject({ kind: 'character', id }).length;

    seedMarkedCharacter('pc-current', '0.1.0');
    seedMarkedCharacter('pc-old', '0.0.9');

    const { cadenceService } = createSessionRuntime(
      campaignRuntime,
      sessionInput({ getEventMetadata: () => ({ turnId: turn.id, policyVersionId: 1 }) })
    ).cadence;

    await cadenceService.execute({ kind: 'advance_time', unit: 'minute', amount: 30 });

    expect(activeEffectCount('pc-current')).toBe(0);
    expect(activeEffectCount('pc-old')).toBe(1);
  });
});
