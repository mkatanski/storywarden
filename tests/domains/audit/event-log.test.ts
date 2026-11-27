import { describe, it } from 'vitest';
import { expect } from '../../support/expect.js';
import { createDatabase, runMigrations } from '#infra/db/database.js';
import { SqliteCampaignRepository } from '#domains/campaign/campaign-repository.js';
import { SqliteSessionRepository } from '#domains/campaign/sessions/session-repository.js';
import { SqliteTurnRepository } from '#domains/audit/turn-repository.js';
import { SqliteEventLog } from '#domains/audit/event-log.js';

describe('SqliteEventLog', () => {
  it('returns parsed recent events', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const events = new SqliteEventLog(db);

    events.append('session_1', 'scene:update', {
      locationId: 'hall',
      round: 2
    });
    events.append('session_1', 'dialogue:add', { speaker: 'Nim' });

    expect(events.listRecent('session_1')).toEqual([
      expect.objectContaining({
        eventId: 2,
        kind: 'dialogue:add',
        payload: { speaker: 'Nim' },
        visibility: 'public',
        turnId: null,
        policyVersionId: null,
        createdAt: expect.any(String)
      }),
      expect.objectContaining({
        eventId: 1,
        kind: 'scene:update',
        payload: { locationId: 'hall', round: 2 },
        visibility: 'public',
        turnId: null,
        policyVersionId: null,
        createdAt: expect.any(String)
      })
    ]);
  });

  it('returns owner audit entries in chronological order for audit rendering', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const events = new SqliteEventLog(db);

    events.append('session_1', 'gm_response', { text: 'Visible narration' });
    events.append('session_1', 'dc_assigned', { dc: 15 }, 'owner_audit');
    events.append('session_1', 'gm_roll', { total: 18 }, 'gm_hidden');

    expect(events.listOwnerAudit('session_1')).toEqual([
      expect.objectContaining({
        eventId: 2,
        kind: 'dc_assigned',
        visibility: 'owner_audit'
      }),
      expect.objectContaining({
        eventId: 3,
        kind: 'gm_roll',
        visibility: 'gm_hidden'
      })
    ]);
  });

  it('auto-populates policy version id for turn-linked events', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const campaigns = new SqliteCampaignRepository(db);
    const sessions = new SqliteSessionRepository(db);
    const turns = new SqliteTurnRepository(db);
    const events = new SqliteEventLog(db);

    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      activePolicyVersion: 1
    });

    const sessionId = sessions.create({
      campaignId,
      title: 'Session 1'
    });

    const turn = turns.start({
      sessionId,
      policyVersionId: 1
    });

    const eventId = events.append(
      sessionId,
      'gm_response',
      { text: 'Auto linked policy metadata' },
      'public',
      { turnId: turn.id }
    );

    expect(events.listRecent(sessionId)).toEqual([
      expect.objectContaining({
        eventId,
        turnId: turn.id,
        policyVersionId: 1
      })
    ]);
  });

  it('names the event log rows when a stored event does not match its schema', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const events = new SqliteEventLog(db);

    events.append('session_1', 'gm_roll', { total: 18 }, 'gm_hidden');
    db.prepare(`UPDATE event_log SET visibility = 'secret' WHERE id = 1`).run();

    expect(() => events.listRecent('session_1')).toThrow(
      /Unexpected event log row read from the database[\s\S]*visibility/
    );
    expect(() => events.listOwnerAudit('session_1')).toThrow(
      /Unexpected event log row read from the database[\s\S]*visibility/
    );
  });

  it('names the event when its stored payload is not valid JSON', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const events = new SqliteEventLog(db);

    events.append('session_1', 'dialogue:add', { speaker: 'Nim' });
    db.prepare(`UPDATE event_log SET payload_json = '{not json' WHERE id = 1`).run();

    expect(() => events.listRecent('session_1')).toThrow(/Invalid payload_json stored for event 1/);
  });
});
