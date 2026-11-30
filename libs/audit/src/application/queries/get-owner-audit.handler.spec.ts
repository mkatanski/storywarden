import { afterEach, describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { closeAudit, openAudit } from '../../testing/audit-fixture';
import { GetOwnerAuditQuery } from './get-owner-audit.query';

afterEach(closeAudit);

describe('GetOwnerAuditHandler', () => {
  it('lists the explanations and the hidden events no explanation covers, newest first', async () => {
    const { queryBus, eventLog, turns, explanations, session, otherSession } = await openAudit();
    const turn = turns.start({ sessionId: session.sessionId, policyVersionId: 1 });
    const metadata = { turnId: turn.id, policyVersionId: 1 };

    eventLog.append(
      session.sessionId,
      'gm_response',
      { text: 'Narration' },
      { visibility: 'public', turn: metadata }
    );
    const explainedEventId = eventLog.append(
      session.sessionId,
      'dc_assigned',
      { dc: 15 },
      { visibility: 'owner_audit', turn: metadata }
    );
    const unexplainedEventId = eventLog.append(
      session.sessionId,
      'policy_activated',
      { version: 2 },
      { visibility: 'owner_audit', turn: undefined }
    );
    eventLog.append(
      otherSession.sessionId,
      'gm_roll',
      { total: 3 },
      { visibility: 'gm_hidden', turn: undefined }
    );
    explanations.create({
      explanationRef: 'exp-1',
      eventId: explainedEventId,
      ...metadata,
      stateIds: ['state-1'],
      visibility: 'owner_audit',
      decisionKind: 'hidden_dc',
      summary: 'Kept the DC hidden from the table.'
    });

    await expect(queryBus.execute(new GetOwnerAuditQuery(session))).resolves.toEqual([
      expect.objectContaining({ eventId: unexplainedEventId, kind: 'policy_activated' }),
      expect.objectContaining({ explanationRef: 'exp-1', eventId: explainedEventId })
    ]);
  });

  it('lists every roll of the session, public or hidden, with its seed and turn, but no other public event', async () => {
    const { queryBus, eventLog, turns, session } = await openAudit();
    const turn = turns.start({ sessionId: session.sessionId, policyVersionId: 1 });
    const inTurn = { turnId: turn.id, policyVersionId: 1 };
    const publicCheck = { kind: 'check', rolls: [{ seed: 11, total: 14 }] };
    const hiddenCheck = { kind: 'check', rolls: [{ seed: 7, total: 18 }] };
    const freeRoll = { notation: '1d8+3', seed: 42, rolls: [5], modifier: 3, total: 8 };

    eventLog.append(session.sessionId, 'resolution_resolved', publicCheck, {
      visibility: 'public',
      turn: inTurn
    });
    eventLog.append(session.sessionId, 'resolution_resolved', hiddenCheck, {
      visibility: 'gm_hidden',
      turn: inTurn
    });
    eventLog.append(session.sessionId, 'dice_rolled', freeRoll, {
      visibility: 'owner_audit',
      turn: inTurn
    });
    eventLog.append(
      session.sessionId,
      'resource_state_changed',
      { amount: 8 },
      { visibility: 'public', turn: inTurn }
    );

    const audit = await queryBus.execute(new GetOwnerAuditQuery(session));

    expect(audit.map((entry) => ('kind' in entry ? [entry.kind, entry.payload] : entry))).toEqual([
      ['dice_rolled', freeRoll],
      ['resolution_resolved', hiddenCheck],
      ['resolution_resolved', publicCheck]
    ]);
    expect(audit).toEqual([
      expect.objectContaining({ turnId: turn.id, visibility: 'owner_audit' }),
      expect.objectContaining({ turnId: turn.id, visibility: 'gm_hidden' }),
      // A public roll keeps its visibility: the players saw it, and the owner sees it too.
      expect.objectContaining({ turnId: turn.id, visibility: 'public' })
    ]);
  });

  it('answers an empty audit for a session without hidden mechanics', async () => {
    const { queryBus, eventLog, session } = await openAudit();
    eventLog.append(
      session.sessionId,
      'gm_response',
      { text: 'Narration' },
      { visibility: 'public', turn: undefined }
    );

    await expect(queryBus.execute(new GetOwnerAuditQuery(session))).resolves.toEqual([]);
  });
});
