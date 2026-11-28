import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { NarrativeStateResolvedEvent } from '../../domain/events/narrative-state-resolved.event';
import { NarrativeThread } from '../../domain/narrative-thread';
import { closeNarrative, openNarrative } from '../../testing/narrative-fixture';
import { ResolveNarrativeStateCommand } from './resolve-narrative-state.command';
import { ResolveNarrativeStateHandler } from './resolve-narrative-state.handler';

afterEach(closeNarrative);

/** The fixture's campaign with the open threads `thr-1` and `thr-2`. */
async function openWithThreads() {
  const fixture = await openNarrative();

  for (const id of ['thr-1', 'thr-2']) {
    fixture.threads.add(
      NarrativeThread.restore({
        id,
        campaignId: fixture.campaignId,
        kind: 'omen',
        title: 'Smoke on the water',
        subjectRefKind: null,
        subjectRefId: null,
        targetRefKind: null,
        targetRefId: null,
        summary: 'The omen keeps returning.',
        visibility: 'reveal_later',
        promotion: 'none',
        status: 'open'
      })
    );
  }

  return fixture;
}

describe('ResolveNarrativeStateHandler', () => {
  it('resolves a state, reports the transition, logs it and publishes its event', async () => {
    const fixture = await openWithThreads();
    const { campaignId, session, turn } = fixture;

    const resolution = await fixture.moduleRef.get(ResolveNarrativeStateHandler).execute(
      new ResolveNarrativeStateCommand(session, {
        stateType: 'thread',
        stateId: 'thr-1',
        terminalStatus: 'superseded',
        reasonCode: 'merged',
        replacementStateId: 'thr-2'
      })
    );
    const closed = await fixture.commandBus.execute(
      new ResolveNarrativeStateCommand(session, {
        stateType: 'thread',
        stateId: 'thr-2',
        terminalStatus: 'closed',
        reasonCode: 'answered'
      })
    );
    const payload = {
      stateType: 'thread' as const,
      stateId: 'thr-1',
      fromStatus: 'open' as const,
      toStatus: 'superseded' as const,
      reasonCode: 'merged',
      replacementStateId: 'thr-2',
      visibility: 'reveal_later' as const
    };

    expect(resolution).toEqual({
      stateType: 'thread',
      stateId: 'thr-1',
      fromStatus: 'open',
      toStatus: 'superseded',
      reasonCode: 'merged',
      row: expect.objectContaining({ id: 'thr-1', status: 'superseded' }),
      replacementStateId: 'thr-2'
    });
    expect(Object.keys(closed)).toEqual([
      'stateType',
      'stateId',
      'fromStatus',
      'toStatus',
      'reasonCode',
      'row'
    ]);
    expect(fixture.eventLog.listRecent(fixture.sessionId, 2)[1]).toEqual(
      expect.objectContaining({
        kind: 'narrative_state_resolved',
        visibility: 'reveal_later',
        turnId: turn.id,
        payload
      })
    );
    expect(fixture.published).toEqual([
      new NarrativeStateResolvedEvent(campaignId, payload),
      new NarrativeStateResolvedEvent(campaignId, {
        ...payload,
        stateId: 'thr-2',
        toStatus: 'closed',
        reasonCode: 'answered',
        replacementStateId: undefined
      })
    ]);
  });

  it('checks the reason and the terminal status before it looks the state up', async () => {
    const fixture = await openWithThreads();
    const resolve = (terminalStatus: 'retired' | 'closed', reasonCode: string) =>
      fixture.commandBus.execute(
        new ResolveNarrativeStateCommand(fixture.session, {
          stateType: 'thread',
          stateId: 'missing_thread',
          terminalStatus,
          reasonCode
        })
      );

    await expect(resolve('closed', ' ')).rejects.toThrow(
      'resolveNarrativeState requires a non-empty reasonCode'
    );
    await expect(resolve('retired', 'gone')).rejects.toThrow(
      'Invalid terminal transition for thread'
    );
    await expect(resolve('closed', 'gone')).rejects.toThrow(
      'Narrative thread not found: missing_thread'
    );
    expect(fixture.eventLog.listRecent(fixture.sessionId)).toEqual([]);
    expect(fixture.published).toEqual([]);
  });
});
