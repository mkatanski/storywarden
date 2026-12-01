import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { createDatabase, runInTransaction, runMigrations } from '@storywarden/core/database';
import { drizzleDatabaseOn, seedCampaign, seedSession } from '@storywarden/core/testing';
import { TurnEndedError } from '../../domain/turn-ended.error';
import { DrizzleTurnRepository } from './drizzle-turn.repository';
import { DrizzleEventLogRepository } from './drizzle-event-log.repository';

/** An event log and the turns of one seeded session on a fresh in-memory database. */
function openSession() {
  const db = createDatabase(':memory:');
  runMigrations(db);
  const database = drizzleDatabaseOn(db);
  const campaignId = seedCampaign(db, {
    name: 'Ashfall',
    playMode: 'solo',
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    activePolicyVersion: 1
  });
  const sessionId = seedSession(db, { campaignId, title: 'Session 1' });

  return {
    db,
    events: new DrizzleEventLogRepository(database),
    turns: new DrizzleTurnRepository(database),
    sessionId
  };
}

describe('DrizzleEventLogRepository', () => {
  it("includes only the session's own events", () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const events = new DrizzleEventLogRepository(drizzleDatabaseOn(db));

    const outsideATurn = { visibility: 'public', turn: undefined } as const;
    const eventId = events.append('session_1', 'gm_response', { text: 'On.' }, outsideATurn);
    const otherEventId = events.append(
      'session_2',
      'gm_response',
      { text: 'Elsewhere.' },
      outsideATurn
    );

    expect(events.includes('session_1', eventId)).toBe(true);
    expect(events.includes('session_1', otherEventId)).toBe(false);
    expect(events.includes('session_1', otherEventId + 1)).toBe(false);
  });

  it('returns parsed recent events', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const events = new DrizzleEventLogRepository(drizzleDatabaseOn(db));

    events.append(
      'session_1',
      'scene:update',
      {
        locationId: 'hall',
        round: 2
      },
      { visibility: 'public', turn: undefined }
    );
    events.append(
      'session_1',
      'dialogue:add',
      { speaker: 'Nim' },
      { visibility: 'public', turn: undefined }
    );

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

    events.append(
      'session_1',
      'gm_response',
      { text: 'Visible narration' },
      { visibility: 'public', turn: undefined }
    );
    events.append(
      'session_1',
      'dc_assigned',
      { dc: 15 },
      { visibility: 'owner_audit', turn: undefined }
    );
    events.append(
      'session_1',
      'gm_roll',
      { total: 18 },
      { visibility: 'gm_hidden', turn: undefined }
    );
    events.append(
      'session_1',
      'resolution_resolved',
      { rolls: [{ seed: 7 }] },
      { visibility: 'public', turn: undefined }
    );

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
      }),
      // A roll is in the owner audit whatever its visibility.
      expect.objectContaining({
        eventId: 4,
        kind: 'resolution_resolved',
        payload: { rolls: [{ seed: 7 }] },
        visibility: 'public'
      })
    ]);
  });

  it('stores the turn and policy version of a turn-linked event', () => {
    const { db, events, turns, sessionId } = openSession();
    const turn = turns.start({ sessionId, policyVersionId: 1 });

    const eventId = events.append(
      sessionId,
      'gm_response',
      { text: 'Linked to its turn' },
      { visibility: 'public', turn: { turnId: turn.id, policyVersionId: 1 } }
    );

    expect(events.listRecent(sessionId)).toEqual([
      expect.objectContaining({
        eventId,
        turnId: turn.id,
        policyVersionId: 1
      })
    ]);
    db.close();
  });

  it('refuses a turn of another session, a missing turn and another policy version, and appends nothing', () => {
    const { db, events, turns, sessionId } = openSession();
    const otherSessionId = seedSession(db, {
      campaignId: seedCampaign(db, { name: 'Emberfall' }),
      title: 'Session 1'
    });
    const otherTurn = turns.start({ sessionId: otherSessionId, policyVersionId: 1 });
    const turn = turns.start({ sessionId, policyVersionId: 1 });
    const appendIn = (turnId: string, policyVersionId: number) => () =>
      events.append(
        sessionId,
        'gm_roll',
        { total: 18 },
        { visibility: 'gm_hidden', turn: { turnId, policyVersionId } }
      );

    expect(appendIn(otherTurn.id, 1)).toThrow(
      `Cannot append event for turn ${otherTurn.id} in another session`
    );
    expect(appendIn('missing-turn', 1)).toThrow(
      'Cannot append event for missing turn missing-turn'
    );
    expect(appendIn(turn.id, 2)).toThrow(
      `Cannot append event with policy version 2 for turn ${turn.id}`
    );
    expect(events.listRecent(sessionId)).toEqual([]);
    db.close();
  });

  it('refuses an event into a completed or a failed turn, or into a turn whose session has ended, and appends nothing', () => {
    const { db, events, turns, sessionId } = openSession();
    const completed = turns.start({ sessionId, policyVersionId: 1 });
    turns.complete({ id: completed.id });
    const failed = turns.start({ sessionId, policyVersionId: 1 });
    turns.fail(failed.id);
    const inProgress = turns.start({ sessionId, policyVersionId: 1 });
    const appendIn = (turnId: string) => () =>
      events.append(
        sessionId,
        'gm_roll',
        { total: 18 },
        { visibility: 'gm_hidden', turn: { turnId, policyVersionId: 1 } }
      );

    expect(appendIn(completed.id)).toThrow(TurnEndedError);
    expect(appendIn(completed.id)).toThrow(`Turn ${completed.id} has already completed`);
    expect(appendIn(failed.id)).toThrow(`Turn ${failed.id} has already failed`);

    db.prepare("UPDATE sessions SET status = 'closed' WHERE id = ?").run(sessionId);

    expect(appendIn(inProgress.id)).toThrow(TurnEndedError);
    expect(appendIn(inProgress.id)).toThrow(
      `Session ${sessionId} has ended, so nothing more can be recorded in its turn ${inProgress.id}`
    );
    expect(events.listRecent(sessionId)).toEqual([]);
    db.close();
  });

  it('rolls back the transaction it runs in when it refuses the event', () => {
    const { db, events, turns, sessionId } = openSession();
    const failed = turns.start({ sessionId, policyVersionId: 1 });
    turns.fail(failed.id);

    expect(() => {
      runInTransaction(db, () => {
        events.append(
          sessionId,
          'policy_change',
          {},
          { visibility: 'owner_audit', turn: undefined }
        );
        events.append(
          sessionId,
          'gm_roll',
          { total: 18 },
          { visibility: 'gm_hidden', turn: { turnId: failed.id, policyVersionId: 1 } }
        );
      });
    }).toThrow(TurnEndedError);
    expect(events.listRecent(sessionId)).toEqual([]);
    db.close();
  });

  it('takes an event that settles a failed turn into a failed turn, also once its session ended, but never into a completed turn', () => {
    const { db, events, turns, sessionId } = openSession();
    const failed = turns.start({ sessionId, policyVersionId: 1 });
    turns.fail(failed.id);
    const completed = turns.start({ sessionId, policyVersionId: 1 });
    turns.complete({ id: completed.id });
    const settling = (turnId: string) => () =>
      events.append(
        sessionId,
        'turn_abandoned',
        {},
        { visibility: 'owner_audit', turn: { turnId, policyVersionId: 1 }, settlesFailedTurn: true }
      );

    const inOpenSession = settling(failed.id)();
    db.prepare("UPDATE sessions SET status = 'closed' WHERE id = ?").run(sessionId);
    const inEndedSession = settling(failed.id)();

    expect(settling(completed.id)).toThrow(`Turn ${completed.id} has already completed`);
    expect(
      events.listRecent(sessionId).map(({ eventId, turnId }) => ({ eventId, turnId }))
    ).toEqual([
      { eventId: inEndedSession, turnId: failed.id },
      { eventId: inOpenSession, turnId: failed.id }
    ]);
    db.close();
  });

  it('checks a turn without appending, as it checks the turn of an event', () => {
    const { db, events, turns, sessionId } = openSession();
    const inProgress = turns.start({ sessionId, policyVersionId: 1 });
    const failed = turns.start({ sessionId, policyVersionId: 1 });
    turns.fail(failed.id);
    const check =
      (turnId: string, policyVersionId = 1) =>
      () => {
        events.checkTurn(sessionId, { turnId, policyVersionId });
      };

    expect(check(inProgress.id)).not.toThrow();
    expect(check(inProgress.id, 2)).toThrow(
      `Cannot append event with policy version 2 for turn ${inProgress.id}`
    );
    expect(check(failed.id)).toThrow(`Turn ${failed.id} has already failed`);

    db.prepare("UPDATE sessions SET status = 'closed' WHERE id = ?").run(sessionId);

    expect(check(inProgress.id)).toThrow(`Session ${sessionId} has ended`);
    expect(events.listRecent(sessionId)).toEqual([]);
    db.close();
  });

  it("lists one turn's rolls and non-public events of the session in chronological order", () => {
    const { db, events, turns, sessionId } = openSession();
    const first = turns.start({ sessionId, policyVersionId: 1 });
    const second = turns.start({ sessionId, policyVersionId: 1 });
    const inFirst = { turnId: first.id, policyVersionId: 1 };

    events.append(sessionId, 'gm_roll', { total: 3 }, { visibility: 'gm_hidden', turn: inFirst });
    events.append(
      sessionId,
      'gm_response',
      { text: 'Visible' },
      { visibility: 'public', turn: inFirst }
    );
    events.append(
      sessionId,
      'dc_assigned',
      { dc: 12 },
      { visibility: 'owner_audit', turn: inFirst }
    );
    events.append(
      sessionId,
      'gm_roll',
      { total: 9 },
      { visibility: 'gm_hidden', turn: { turnId: second.id, policyVersionId: 1 } }
    );
    events.append(sessionId, 'policy_change', {}, { visibility: 'owner_audit', turn: undefined });
    events.append(sessionId, 'dice_rolled', { seed: 4 }, { visibility: 'public', turn: inFirst });
    events.append(
      sessionId,
      'resolution_resolved',
      { rolls: [{ seed: 9 }] },
      { visibility: 'public', turn: { turnId: second.id, policyVersionId: 1 } }
    );

    expect(events.listOwnerAuditOfTurn(sessionId, first.id)).toEqual([
      expect.objectContaining({ kind: 'gm_roll', visibility: 'gm_hidden', turnId: first.id }),
      expect.objectContaining({ kind: 'dc_assigned', visibility: 'owner_audit', turnId: first.id }),
      expect.objectContaining({ kind: 'dice_rolled', visibility: 'public', turnId: first.id })
    ]);
    expect(events.listOwnerAuditOfTurn('other-session', first.id)).toEqual([]);
    db.close();
  });

  it('tells whether a session logged an event of a kind, whatever its visibility', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const events = new DrizzleEventLogRepository(drizzleDatabaseOn(db));

    events.append(
      'session_1',
      'session_opening_completed',
      { text: 'Dawn.' },
      { visibility: 'public', turn: undefined }
    );
    events.append(
      'session_1',
      'gm_roll',
      { total: 18 },
      { visibility: 'gm_hidden', turn: undefined }
    );

    expect(events.hasEvent('session_1', 'session_opening_completed')).toBe(true);
    expect(events.hasEvent('session_1', 'gm_roll')).toBe(true);
    expect(events.hasEvent('session_1', 'session_opening_failed')).toBe(false);
    expect(events.hasEvent('session_2', 'session_opening_completed')).toBe(false);
  });

  it("finds the session's newest event of the kinds it names, whatever its visibility", () => {
    const { db, events, sessionId } = openSession();
    const outsideATurn = { visibility: 'public', turn: undefined } as const;
    const kinds = ['session_opening_started', 'session_opening_completed'];

    expect(events.findLatest(sessionId, { kinds })).toBeNull();

    events.append(sessionId, 'session_opening_started', {}, outsideATurn);
    const completedId = events.append(sessionId, 'session_opening_completed', {}, outsideATurn);
    events.append(sessionId, 'gm_roll', {}, { visibility: 'gm_hidden', turn: undefined });
    events.append('other-session', 'session_opening_started', {}, outsideATurn);

    expect(events.findLatest(sessionId, { kinds })).toEqual(
      expect.objectContaining({ eventId: completedId, kind: 'session_opening_completed' })
    );
    expect(events.findLatest(sessionId, { kinds: ['gm_roll'] })).toEqual(
      expect.objectContaining({ kind: 'gm_roll', visibility: 'gm_hidden' })
    );
    db.close();
  });

  it('finds the newest event of a kind among the events of one turn', () => {
    const { db, events, turns, sessionId } = openSession();
    const first = turns.start({ sessionId, policyVersionId: 1 });
    const second = turns.start({ sessionId, policyVersionId: 1 });
    const inTurn = (turnId: string) =>
      ({ visibility: 'public', turn: { turnId, policyVersionId: 1 } }) as const;

    const inputId = events.append(sessionId, 'player_input', {}, inTurn(first.id));
    events.append(sessionId, 'player_input', {}, inTurn(second.id));

    expect(events.findLatest(sessionId, { kinds: ['player_input'], turnId: first.id })).toEqual(
      expect.objectContaining({ eventId: inputId, turnId: first.id })
    );
    expect(events.findLatest(sessionId, { kinds: ['gm_response'], turnId: first.id })).toBeNull();
    db.close();
  });

  it("lists the session's newest events of the kinds it names, newest first, however many others came between", () => {
    const { db, events, sessionId } = openSession();
    const outsideATurn = { visibility: 'public', turn: undefined } as const;
    const kinds = ['player_input', 'gm_response'];

    expect(events.listLatest(sessionId, { kinds, limit: 2 })).toEqual([]);

    events.append(sessionId, 'player_input', { text: 'I wait.' }, outsideATurn);
    const inputId = events.append(sessionId, 'player_input', { text: 'I knock.' }, outsideATurn);
    const responseId = events.append(sessionId, 'gm_response', { text: 'Open.' }, outsideATurn);
    for (let roll = 0; roll < 10; roll += 1) {
      events.append(sessionId, 'dice_rolled', { total: roll }, outsideATurn);
    }
    events.append('other-session', 'gm_response', { text: 'Elsewhere.' }, outsideATurn);

    expect(events.listLatest(sessionId, { kinds, limit: 2 })).toEqual([
      expect.objectContaining({
        eventId: responseId,
        kind: 'gm_response',
        payload: { text: 'Open.' }
      }),
      expect.objectContaining({
        eventId: inputId,
        kind: 'player_input',
        payload: { text: 'I knock.' }
      })
    ]);
    expect(events.listLatest(sessionId, { kinds, limit: 10 }).map(({ kind }) => kind)).toEqual([
      'gm_response',
      'player_input',
      'player_input'
    ]);
    expect(events.listLatest(sessionId, { kinds: ['session_ended'], limit: 10 })).toEqual([]);
    db.close();
  });

  it('lists the newest events of a kind whatever their visibility', () => {
    const { db, events, sessionId } = openSession();

    events.append(sessionId, 'gm_roll', { total: 3 }, { visibility: 'gm_hidden', turn: undefined });
    events.append(sessionId, 'gm_roll', { total: 9 }, { visibility: 'public', turn: undefined });

    expect(
      events
        .listLatest(sessionId, { kinds: ['gm_roll'], limit: 5 })
        .map(({ payload, visibility }) => ({ payload, visibility }))
    ).toEqual([
      { payload: { total: 9 }, visibility: 'public' },
      { payload: { total: 3 }, visibility: 'gm_hidden' }
    ]);
    db.close();
  });

  it('names the event log rows when a stored event does not match its schema', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const events = new DrizzleEventLogRepository(drizzleDatabaseOn(db));

    events.append(
      'session_1',
      'gm_roll',
      { total: 18 },
      { visibility: 'gm_hidden', turn: undefined }
    );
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

    events.append(
      'session_1',
      'dialogue:add',
      { speaker: 'Nim' },
      { visibility: 'public', turn: undefined }
    );
    db.prepare(`UPDATE event_log SET payload_json = '{not json' WHERE id = 1`).run();

    expect(() => events.listRecent('session_1')).toThrow(/Invalid payload_json stored for event 1/);
  });
});
