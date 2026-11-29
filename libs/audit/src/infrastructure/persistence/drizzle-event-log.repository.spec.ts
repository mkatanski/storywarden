import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { drizzleDatabaseOn, seedCampaign, seedSession } from '@storywarden/core/testing';
import { DrizzleTurnRepository } from './drizzle-turn.repository';
import { DrizzleEventLogRepository } from './drizzle-event-log.repository';

describe('DrizzleEventLogRepository', () => {
  it("includes only the session's own events", () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const events = new DrizzleEventLogRepository(drizzleDatabaseOn(db));

    const eventId = events.append('session_1', 'gm_response', { text: 'On.' });
    const otherEventId = events.append('session_2', 'gm_response', { text: 'Elsewhere.' });

    expect(events.includes('session_1', eventId)).toBe(true);
    expect(events.includes('session_1', otherEventId)).toBe(false);
    expect(events.includes('session_1', otherEventId + 1)).toBe(false);
  });

  it('returns parsed recent events', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const events = new DrizzleEventLogRepository(drizzleDatabaseOn(db));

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
    const events = new DrizzleEventLogRepository(drizzleDatabaseOn(db));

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
    const database = drizzleDatabaseOn(db);
    const turns = new DrizzleTurnRepository(database);
    const events = new DrizzleEventLogRepository(database);

    const campaignId = seedCampaign(db, {
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      activePolicyVersion: 1
    });

    const sessionId = seedSession(db, {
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

  it('tells whether a session logged an event of a kind, whatever its visibility', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const events = new DrizzleEventLogRepository(drizzleDatabaseOn(db));

    events.append('session_1', 'session_opening_completed', { text: 'Dawn.' });
    events.append('session_1', 'gm_roll', { total: 18 }, 'gm_hidden');

    expect(events.hasEvent('session_1', 'session_opening_completed')).toBe(true);
    expect(events.hasEvent('session_1', 'gm_roll')).toBe(true);
    expect(events.hasEvent('session_1', 'session_opening_failed')).toBe(false);
    expect(events.hasEvent('session_2', 'session_opening_completed')).toBe(false);
  });

  it('names the event log rows when a stored event does not match its schema', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const events = new DrizzleEventLogRepository(drizzleDatabaseOn(db));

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
    const events = new DrizzleEventLogRepository(drizzleDatabaseOn(db));

    events.append('session_1', 'dialogue:add', { speaker: 'Nim' });
    db.prepare(`UPDATE event_log SET payload_json = '{not json' WHERE id = 1`).run();

    expect(() => events.listRecent('session_1')).toThrow(/Invalid payload_json stored for event 1/);
  });
});
