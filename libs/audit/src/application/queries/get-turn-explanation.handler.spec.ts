import { afterEach, describe, it } from 'vitest';
import type { Visibility } from '@storywarden/shared/domain';
import { expect } from '@storywarden/shared/testing';
import { closeAudit, openAudit } from '../../testing/audit-fixture';
import { GetTurnExplanationQuery } from './get-turn-explanation.query';

afterEach(closeAudit);

describe('GetTurnExplanationHandler', () => {
  it("explains the session's latest turn, or a turn of the session by id", async () => {
    const { queryBus, eventLog, turns, explanations, session } = await openAudit();
    const first = turns.start({ sessionId: session.sessionId, policyVersionId: 1 });
    const latest = turns.start({ sessionId: session.sessionId, policyVersionId: 1 });
    const eventId = eventLog.append(
      session.sessionId,
      'dc_assigned',
      { dc: 12 },
      { visibility: 'owner_audit', turn: { turnId: first.id, policyVersionId: 1 } }
    );
    explanations.create({
      explanationRef: 'exp-1',
      eventId,
      turnId: first.id,
      policyVersionId: 1,
      stateIds: [],
      visibility: 'owner_audit',
      decisionKind: 'hidden_dc',
      summary: 'Kept the DC hidden.'
    });

    await expect(
      queryBus.execute(new GetTurnExplanationQuery(session, 'latest', 2))
    ).resolves.toEqual({
      turnId: latest.id,
      sequence: 2,
      policyVersionId: 1,
      currentActivePolicyVersion: 2,
      playerInputEventId: null,
      gmResponseEventId: null,
      audit: []
    });
    await expect(
      queryBus.execute(new GetTurnExplanationQuery(session, first.id, 1))
    ).resolves.toMatchObject({
      turnId: first.id,
      sequence: 1,
      // The explanation covers its event, so the event is not listed again.
      audit: [expect.objectContaining({ explanationRef: 'exp-1', eventId })]
    });
  });

  it("lists the turn's hidden events that no explanation covers, newest first", async () => {
    const { queryBus, eventLog, turns, session } = await openAudit();
    const turn = turns.start({ sessionId: session.sessionId, policyVersionId: 1 });
    const other = turns.start({ sessionId: session.sessionId, policyVersionId: 1 });
    const append = (kind: string, visibility: Visibility, turnId: string | undefined) =>
      eventLog.append(
        session.sessionId,
        kind,
        { kind },
        {
          visibility,
          turn: turnId === undefined ? undefined : { turnId, policyVersionId: 1 }
        }
      );

    const hiddenRoll = append('resolution_resolved', 'gm_hidden', turn.id);
    append('gm_response', 'public', turn.id);
    const hiddenDc = append('dc_assigned', 'owner_audit', turn.id);
    append('resolution_resolved', 'gm_hidden', other.id);
    append('policy_change', 'owner_audit', undefined);

    const dossier = await queryBus.execute(new GetTurnExplanationQuery(session, turn.id, 1));

    expect(dossier?.audit).toEqual([
      expect.objectContaining({ eventId: hiddenDc, kind: 'dc_assigned', turnId: turn.id }),
      expect.objectContaining({ eventId: hiddenRoll, kind: 'resolution_resolved', turnId: turn.id })
    ]);
  });

  it('finds no turn of another session, no unknown turn and no latest turn of a fresh session', async () => {
    const { queryBus, turns, session, otherSession } = await openAudit();
    const otherTurn = turns.start({ sessionId: otherSession.sessionId, policyVersionId: 1 });

    await expect(
      queryBus.execute(new GetTurnExplanationQuery(session, otherTurn.id, 1))
    ).resolves.toBeNull();
    await expect(
      queryBus.execute(new GetTurnExplanationQuery(session, 'no-such-turn', 1))
    ).resolves.toBeNull();
    await expect(
      queryBus.execute(new GetTurnExplanationQuery(session, 'latest', 1))
    ).resolves.toBeNull();
  });
});
