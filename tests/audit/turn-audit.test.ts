import { describe, expect, it } from 'vitest';
import { collectOwnerAuditEntries } from '../../src/audit/turn-audit.js';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createEventLog } from '../../src/memory/event-log.js';

describe('collectOwnerAuditEntries', () => {
  it('returns owner-visible hidden mechanics while excluding public chatter', () => {
    const entries = collectOwnerAuditEntries([
      { kind: 'gm_response', visibility: 'public', payload: { text: 'Narration' } },
      { kind: 'dc_assigned', visibility: 'owner_audit', payload: { dc: 15, label: 'Survival' } },
      { kind: 'gm_roll', visibility: 'gm_hidden', payload: { total: 18 } },
      { kind: 'foreshadowing', visibility: 'reveal_later', payload: { clue: 'bell toll' } }
    ]);

    expect(entries).toEqual([
      expect.objectContaining({ kind: 'dc_assigned', visibility: 'owner_audit' }),
      expect.objectContaining({ kind: 'gm_roll', visibility: 'gm_hidden' }),
      expect.objectContaining({ kind: 'foreshadowing', visibility: 'reveal_later' })
    ]);
  });
});

describe('createEventLog visibility', () => {
  it('persists and returns visibility metadata while defaulting to public', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const eventLog = createEventLog(db);

    eventLog.append('session-1', 'gm_response', { text: 'Visible narration' });
    eventLog.append('session-1', 'gm_roll', { total: 18 }, 'gm_hidden');

    expect(eventLog.listRecent('session-1', 10)).toEqual([
      {
        kind: 'gm_roll',
        payload: { total: 18 },
        visibility: 'gm_hidden'
      },
      {
        kind: 'gm_response',
        payload: { text: 'Visible narration' },
        visibility: 'public'
      }
    ]);
  });
});
