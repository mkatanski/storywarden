import { describe, expect, it } from 'vitest';
import { collectOwnerAuditEntries, serializeOwnerAudit } from '../../src/audit/turn-audit.js';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository.js';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createExplanationRepository } from '../../src/db/repositories/explanation-repository.js';
import { createEventLog } from '../../src/memory/event-log.js';
import { createSessionRepository } from '../../src/db/repositories/session-repository.js';
import { createTurnRepository } from '../../src/db/repositories/turn-repository.js';

describe('collectOwnerAuditEntries', () => {
  it('returns owner-visible hidden mechanics while excluding public chatter', () => {
    const entries = collectOwnerAuditEntries([
      {
        eventId: 1,
        kind: 'gm_response',
        visibility: 'public',
        payload: { text: 'Narration' },
        turnId: null,
        policyVersionId: null
      },
      {
        eventId: 2,
        kind: 'dc_assigned',
        visibility: 'owner_audit',
        payload: { dc: 15, label: 'Survival' },
        turnId: null,
        policyVersionId: null
      },
      {
        eventId: 3,
        kind: 'gm_roll',
        visibility: 'gm_hidden',
        payload: { total: 18 },
        turnId: null,
        policyVersionId: null
      },
      {
        eventId: 4,
        kind: 'foreshadowing',
        visibility: 'reveal_later',
        payload: { clue: 'bell toll' },
        turnId: null,
        policyVersionId: null
      }
    ]);

    expect(entries).toEqual([
      expect.objectContaining({ kind: 'dc_assigned', visibility: 'owner_audit' }),
      expect.objectContaining({ kind: 'gm_roll', visibility: 'gm_hidden' }),
      expect.objectContaining({ kind: 'foreshadowing', visibility: 'reveal_later' })
    ]);
  });

  it('returns newest-first structured owner-audit summaries', () => {
    const entries = collectOwnerAuditEntries([
      {
        explanationRef: 'exp-1',
        eventId: 10,
        turnId: 'turn-1',
        policyVersionId: 1,
        visibility: 'owner_audit',
        decisionKind: 'policy_change',
        summary: 'Activated policy v2 for the next turn.',
        outcomeEventId: null,
        createdAt: '2026-04-19T10:00:00.000Z'
      },
      {
        explanationRef: 'exp-2',
        eventId: 11,
        turnId: 'turn-2',
        policyVersionId: 2,
        visibility: 'gm_hidden',
        decisionKind: 'hidden_dc',
        summary: 'Kept the DC hidden from the table.',
        outcomeEventId: 12,
        createdAt: '2026-04-19T11:00:00.000Z'
      }
    ]);

    expect(entries.map((entry) => entry.explanationRef)).toEqual(['exp-2', 'exp-1']);
    expect(serializeOwnerAudit(entries)).toBe(`Audit: ${JSON.stringify(entries, null, 2)}`);
  });
});

describe('createExplanationRepository', () => {
  it('stores explanation envelopes linked to turns and events', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const sessions = createSessionRepository(db);
    const turns = createTurnRepository(db);
    const events = createEventLog(db);
    const explanations = createExplanationRepository(db);

    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo'
    });
    const sessionId = sessions.create({
      campaignId,
      title: 'Session 1'
    });
    const turn = turns.start({
      sessionId,
      policyVersionId: 1
    });

    const hiddenEventId = events.append(
      sessionId,
      'dc_assigned',
      { dc: 15, label: 'Survival' },
      'owner_audit',
      { turnId: turn.id, policyVersionId: 1 }
    );

    const outcomeEventId = events.append(
      sessionId,
      'gm_response',
      { text: 'The swollen wood gives way.' },
      'public',
      { turnId: turn.id, policyVersionId: 1 }
    );

    explanations.create({
      explanationRef: 'exp-1',
      eventId: hiddenEventId,
      turnId: turn.id,
      policyVersionId: 1,
      visibility: 'owner_audit',
      decisionKind: 'hidden_dc',
      summary: 'Kept the DC hidden from the table.',
      outcomeEventId
    });

    expect(explanations.listBySession(sessionId)).toEqual([
      expect.objectContaining({
        explanationRef: 'exp-1',
        eventId: hiddenEventId,
        turnId: turn.id,
        policyVersionId: 1,
        visibility: 'owner_audit',
        decisionKind: 'hidden_dc',
        summary: 'Kept the DC hidden from the table.',
        outcomeEventId
      })
    ]);

    expect(explanations.listByTurn(turn.id)).toEqual([
      expect.objectContaining({
        explanationRef: 'exp-1',
        eventId: hiddenEventId,
        turnId: turn.id,
        policyVersionId: 1,
        visibility: 'owner_audit',
        decisionKind: 'hidden_dc',
        summary: 'Kept the DC hidden from the table.',
        outcomeEventId
      })
    ]);

    expect(() =>
      explanations.create({
        explanationRef: 'exp-2',
        eventId: hiddenEventId,
        turnId: turn.id,
        policyVersionId: 1,
        visibility: 'owner_audit',
        decisionKind: 'hidden_dc',
        summary: 'Duplicate explanation should be rejected.',
        outcomeEventId
      })
    ).toThrow(/duplicate explanation/i);
  });
});

describe('serializeOwnerAudit', () => {
  it('preserves the legacy audit payload shape', () => {
    expect(
      serializeOwnerAudit([
        {
          eventId: 2,
          kind: 'dc_assigned',
          payload: { dc: 15, label: 'Survival' },
          visibility: 'owner_audit',
          turnId: 'turn-1',
          policyVersionId: 3
        }
      ])
    ).toBe(`Audit: ${JSON.stringify(
      [
        {
          kind: 'dc_assigned',
          payload: { dc: 15, label: 'Survival' },
          visibility: 'owner_audit'
        }
      ],
      null,
      2
    )}`);
  });
});
