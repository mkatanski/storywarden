import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { NarrativeStatePromotedEvent } from '../../domain/events/narrative-state-promoted.event';
import { NarrativeThread } from '../../domain/narrative-thread';
import { closeNarrative, openNarrative } from '../../testing/narrative-fixture';
import { PromoteNarrativeStateCommand } from './promote-narrative-state.command';
import { PromoteNarrativeStateHandler } from './promote-narrative-state.handler';

afterEach(closeNarrative);

/** The fixture's campaign with one hidden, resolved thread, `thr-1`. */
async function openWithThread() {
  const fixture = await openNarrative();

  fixture.threads.add(
    NarrativeThread.restore({
      id: 'thr-1',
      campaignId: fixture.campaignId,
      kind: 'omen',
      title: 'Smoke on the water',
      subjectRefKind: null,
      subjectRefId: null,
      targetRefKind: null,
      targetRefId: null,
      summary: 'The omen kept returning.',
      visibility: 'gm_hidden',
      promotion: 'none',
      status: 'resolved'
    })
  );

  return fixture;
}

describe('PromoteNarrativeStateHandler', () => {
  it('promotes a state whatever its status, logs it with the state visibility and publishes its event', async () => {
    const fixture = await openWithThread();
    const { campaignId, session, turn } = fixture;
    const command = new PromoteNarrativeStateCommand(session, {
      stateType: 'thread',
      stateId: 'thr-1',
      promotion: 'gm_context'
    });
    const payload = {
      stateType: 'thread' as const,
      stateId: 'thr-1',
      promotion: 'gm_context' as const,
      visibility: 'gm_hidden' as const,
      status: 'resolved' as const
    };

    await expect(
      fixture.moduleRef.get(PromoteNarrativeStateHandler).execute(command)
    ).resolves.toMatchObject({ id: 'thr-1', promotion: 'gm_context', status: 'resolved' });
    await expect(fixture.commandBus.execute(command)).resolves.toMatchObject({
      promotion: 'gm_context'
    });
    expect(fixture.eventLog.listRecent(fixture.sessionId, 1)).toEqual([
      expect.objectContaining({
        kind: 'narrative_state_promoted',
        visibility: 'gm_hidden',
        turnId: turn.id,
        payload
      })
    ]);
    expect(fixture.published).toEqual([
      new NarrativeStatePromotedEvent(campaignId, payload),
      new NarrativeStatePromotedEvent(campaignId, payload)
    ]);
  });

  it('logs and publishes nothing when the campaign has no state of that type and id', async () => {
    const fixture = await openWithThread();

    await expect(
      fixture.commandBus.execute(
        new PromoteNarrativeStateCommand(fixture.session, {
          stateType: 'relationship',
          stateId: 'thr-1',
          promotion: 'gm_context'
        })
      )
    ).rejects.toThrow('Narrative relationship not found: thr-1');
    expect(fixture.eventLog.listRecent(fixture.sessionId)).toEqual([]);
    expect(fixture.published).toEqual([]);
  });
});
