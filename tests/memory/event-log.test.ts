import { describe, expect, it } from 'vitest';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createEventLog } from '../../src/memory/event-log.js';

describe('createEventLog', () => {
  it('returns parsed recent events', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const events = createEventLog(db);

    events.append('session_1', 'scene:update', {
      locationId: 'hall',
      round: 2
    });
    events.append('session_1', 'dialogue:add', { speaker: 'Nim' });

    expect(events.listRecent('session_1')).toEqual([
      {
        kind: 'dialogue:add',
        payload: { speaker: 'Nim' },
        visibility: 'public'
      },
      {
        kind: 'scene:update',
        payload: { locationId: 'hall', round: 2 },
        visibility: 'public'
      }
    ]);
  });
});
