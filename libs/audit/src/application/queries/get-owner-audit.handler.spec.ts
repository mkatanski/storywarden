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
