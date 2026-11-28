import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { closeAudit, openAudit } from '../../testing/audit-fixture';
import { GetTurnExplanationQuery } from './get-turn-explanation.query';

afterEach(closeAudit);

describe('GetTurnExplanationHandler', () => {
  it("explains the session's latest turn, or a turn of the session by id", async () => {
    const { queryBus, eventLog, turns, explanations, session } = await openAudit();
    const first = turns.start({ sessionId: session.sessionId, policyVersionId: 1 });
    const latest = turns.start({ sessionId: session.sessionId, policyVersionId: 1 });
    const eventId = eventLog.append(session.sessionId, 'dc_assigned', { dc: 12 }, 'owner_audit', {
      turnId: first.id
    });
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
      explanations: []
    });
    await expect(
      queryBus.execute(new GetTurnExplanationQuery(session, first.id, 1))
    ).resolves.toMatchObject({
      turnId: first.id,
      sequence: 1,
      explanations: [expect.objectContaining({ explanationRef: 'exp-1', eventId })]
    });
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
