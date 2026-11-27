import { describe, expect, it } from 'vitest';
import { collectOwnerAuditEntries } from '#domains/audit/turn-audit.js';
import { SqliteCampaignRepository } from '#domains/campaign/campaign-repository.js';
import { createDatabase, runMigrations } from '#infra/db/database.js';
import { SqliteExplanationRepository } from '#domains/audit/explanation-repository.js';
import { SqliteEventLog } from '#domains/audit/event-log.js';
import { SqliteSessionRepository } from '#domains/campaign/sessions/session-repository.js';
import { SqliteTurnRepository } from '#domains/audit/turn-repository.js';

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
        stateIds: ['state-1'],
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
        stateIds: ['state-2', 'state-3'],
        visibility: 'gm_hidden',
        decisionKind: 'hidden_dc',
        summary: 'Kept the DC hidden from the table.',
        outcomeEventId: 12,
        createdAt: '2026-04-19T11:00:00.000Z'
      }
    ]);

    expect(entries.map((entry) => entry.explanationRef)).toEqual(['exp-2', 'exp-1']);
  });

  it('breaks owner-audit timestamp ties by event id descending', () => {
    const entries = collectOwnerAuditEntries([
      {
        explanationRef: 'exp-1',
        eventId: 10,
        turnId: 'turn-1',
        policyVersionId: 1,
        stateIds: ['state-1'],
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
        stateIds: ['state-2'],
        visibility: 'gm_hidden',
        decisionKind: 'hidden_dc',
        summary: 'Kept the DC hidden from the table.',
        outcomeEventId: 12,
        createdAt: '2026-04-19T10:00:00.000Z'
      }
    ]);

    expect(entries.map((entry) => entry.explanationRef)).toEqual(['exp-2', 'exp-1']);
  });
});

describe('SqliteExplanationRepository', () => {
  it('stores explanation envelopes linked to turns and events', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = new SqliteCampaignRepository(db);
    const sessions = new SqliteSessionRepository(db);
    const turns = new SqliteTurnRepository(db);
    const events = new SqliteEventLog(db);
    const explanations = new SqliteExplanationRepository(db);

    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0'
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
      stateIds: ['state-1'],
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
        stateIds: ['state-1'],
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
        stateIds: ['state-1'],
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
        stateIds: ['state-1'],
        visibility: 'owner_audit',
        decisionKind: 'hidden_dc',
        summary: 'Duplicate explanation should be rejected.',
        outcomeEventId
      })
    ).toThrow(/duplicate explanation/i);
  });

  it('fails closed on malformed explanation state id payloads', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = new SqliteCampaignRepository(db);
    const sessions = new SqliteSessionRepository(db);
    const turns = new SqliteTurnRepository(db);
    const events = new SqliteEventLog(db);
    const explanations = new SqliteExplanationRepository(db);

    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0'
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

    db.prepare(
      `INSERT INTO turn_explanations (
         explanation_ref,
         event_log_id,
         turn_id,
         policy_version_id,
         state_ids_json,
         visibility,
         decision_kind,
         summary,
         outcome_event_id
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'exp-corrupt',
      hiddenEventId,
      turn.id,
      1,
      '{"not":"an array"}',
      'owner_audit',
      'hidden_dc',
      'Kept the DC hidden from the table.',
      null
    );

    expect(() => explanations.listByTurn(turn.id)).toThrow(
      /Malformed turn_explanations\.state_ids_json: expected JSON array of strings/
    );
  });
});
