import { afterEach, describe, it } from 'vitest';
import { seedCampaign, seedSession } from '@storywarden/core/testing';
import { expect } from '@storywarden/shared/testing';
import { NarrativeInfluenceRecordedEvent } from '../../domain/events/narrative-influence-recorded.event';
import { NarrativeThread } from '../../domain/narrative-thread';
import {
  closeNarrative,
  openNarrative,
  type NarrativeFixture
} from '../../testing/narrative-fixture';
import { RecordNarrativeInfluenceCommand } from './record-narrative-influence.command';
import { RecordNarrativeInfluenceHandler } from './record-narrative-influence.handler';

afterEach(closeNarrative);

/** The fixture's campaign with a public thread `thr-1` and a hidden thread `thr-2`. */
async function openWithThreads() {
  const fixture = await openNarrative();

  for (const [id, visibility] of [
    ['thr-1', 'public'],
    ['thr-2', 'gm_hidden']
  ] as const) {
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
        visibility,
        promotion: 'none',
        status: 'open'
      })
    );
  }

  return fixture;
}

describe('RecordNarrativeInfluenceHandler', () => {
  it('persists an influence with an outcome event, with the most restrictive visibility', async () => {
    const fixture = await openWithThreads();
    const { session, sessionId, turn } = fixture;
    const outcomeEventId = fixture.eventLog.append(
      sessionId,
      'gm_response',
      { text: 'On.' },
      { visibility: 'public', turn: { turnId: turn.id, policyVersionId: turn.policyVersionId } }
    );

    const influence = await fixture.moduleRef.get(RecordNarrativeInfluenceHandler).execute(
      new RecordNarrativeInfluenceCommand(session, {
        stateIds: ['thr-1', 'thr-2'],
        outcomeEventId,
        summary: 'The omens steer the party.'
      })
    );

    expect(influence).toMatchObject({
      decisionKind: 'narrative_influence',
      turnId: turn.id,
      stateIds: ['thr-1', 'thr-2'],
      visibility: 'owner_audit',
      outcomeEventId
    });
    expect(fixture.eventLog.listRecent(sessionId, 1)).toEqual([
      expect.objectContaining({
        kind: 'narrative_influence_recorded',
        visibility: 'gm_hidden',
        turnId: turn.id
      })
    ]);
    expect(fixture.published).toEqual([new NarrativeInfluenceRecordedEvent(sessionId, influence)]);
  });

  it('queues an influence without an outcome event until its turn finalizes it', async () => {
    const fixture = await openWithThreads();
    const { session, sessionId, turn } = fixture;

    const influence = await fixture.commandBus.execute(
      new RecordNarrativeInfluenceCommand(session, {
        stateIds: ['thr-1'],
        summary: 'The omen steers the party.'
      })
    );

    expect(influence).toMatchObject({ eventId: null, outcomeEventId: null, visibility: 'public' });
    expect(fixture.pendingNarrativeInfluences.listByTurn(turn.id)).toEqual([
      expect.objectContaining({ explanationRef: influence.explanationRef })
    ]);
    expect(fixture.eventLog.listRecent(sessionId)).toEqual([]);
    expect(fixture.published).toEqual([new NarrativeInfluenceRecordedEvent(sessionId, influence)]);
  });

  it.each([
    {
      ended: 'a turn that failed',
      end: ({ turns, turn }: NarrativeFixture) => {
        turns.fail(turn.id);
      },
      refusal: ({ turn }: NarrativeFixture) => `Turn ${turn.id} has already failed`
    },
    {
      ended: 'a turn that completed',
      end: ({ turns, turn }: NarrativeFixture) => {
        turns.complete({ id: turn.id });
      },
      refusal: ({ turn }: NarrativeFixture) => `Turn ${turn.id} has already completed`
    },
    {
      ended: 'a turn whose session ended',
      end: ({ db, sessionId }: NarrativeFixture) => {
        db.prepare("UPDATE sessions SET status = 'closed' WHERE id = ?").run(sessionId);
      },
      refusal: ({ sessionId }: NarrativeFixture) => `Session ${sessionId} has ended`
    }
  ])(
    'queues no influence without an outcome event in $ended, and publishes nothing',
    async ({ end, refusal }) => {
      const fixture = await openWithThreads();
      end(fixture);

      await expect(
        fixture.commandBus.execute(
          new RecordNarrativeInfluenceCommand(fixture.session, {
            stateIds: ['thr-1'],
            summary: 'Too late.'
          })
        )
      ).rejects.toThrow(refusal(fixture));
      expect(fixture.pendingNarrativeInfluences.listByTurn(fixture.turn.id)).toEqual([]);
      expect(fixture.published).toEqual([]);
    }
  );

  it('records and publishes nothing outside a turn or for a state the campaign lacks', async () => {
    const fixture = await openWithThreads();
    const { campaign, session, sessionId, turn } = fixture;

    await expect(
      fixture.commandBus.execute(
        new RecordNarrativeInfluenceCommand(
          { ...campaign, sessionId },
          { stateIds: ['thr-1'], summary: 'No turn.' }
        )
      )
    ).rejects.toThrow('record_narrative_influence requires turn metadata');
    await expect(
      fixture.commandBus.execute(
        new RecordNarrativeInfluenceCommand(session, {
          stateIds: ['thr-1', 'missing_state'],
          summary: 'A missing state.'
        })
      )
    ).rejects.toThrow('Narrative state not found: missing_state');
    expect(fixture.pendingNarrativeInfluences.listByTurn(turn.id)).toEqual([]);
    expect(fixture.published).toEqual([]);
  });

  it('refuses an outcome event of another session, and records and publishes nothing', async () => {
    const fixture = await openWithThreads();
    const { db, session, turn } = fixture;
    const otherSessionId = seedSession(db, { campaignId: seedCampaign(db) });
    const otherOutcomeEventId = fixture.eventLog.append(
      otherSessionId,
      'gm_response',
      { text: 'Elsewhere.' },
      { visibility: 'public', turn: undefined }
    );

    await expect(
      fixture.commandBus.execute(
        new RecordNarrativeInfluenceCommand(session, {
          stateIds: ['thr-1'],
          outcomeEventId: otherOutcomeEventId,
          summary: "Another session's outcome."
        })
      )
    ).rejects.toThrow(`Outcome event not found: ${String(otherOutcomeEventId)}`);
    await expect(
      fixture.commandBus.execute(
        new RecordNarrativeInfluenceCommand(session, {
          stateIds: ['thr-1'],
          outcomeEventId: otherOutcomeEventId + 1,
          summary: 'No such outcome.'
        })
      )
    ).rejects.toThrow(`Outcome event not found: ${String(otherOutcomeEventId + 1)}`);
    expect(fixture.eventLog.listRecent(session.sessionId)).toEqual([]);
    expect(fixture.pendingNarrativeInfluences.listByTurn(turn.id)).toEqual([]);
    expect(fixture.published).toEqual([]);
  });
});
