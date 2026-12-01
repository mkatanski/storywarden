import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { createDatabase, runMigrations, type GameDb } from '@storywarden/core/database';
import {
  drizzleDatabaseOn,
  holdWriteLock,
  seedCampaign,
  seedSession
} from '@storywarden/core/testing';
import { expect } from '@storywarden/shared/testing';
import { DrizzleEventLogRepository } from './drizzle-event-log.repository';
import { DrizzleTurnRepository } from './drizzle-turn.repository';

const tempDirs: string[] = [];
const openConnections: GameDb[] = [];

/** A file database with a session and its turn in progress. */
async function openSessionInFile() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'storywarden-event-log-'));
  tempDirs.push(dir);
  const file = path.join(dir, 'game.sqlite');
  const db = createDatabase(file);
  openConnections.push(db);
  runMigrations(db);
  const database = drizzleDatabaseOn(db);
  const sessionId = seedSession(db, { campaignId: seedCampaign(db), title: 'Session 1' });
  const turn = new DrizzleTurnRepository(database).start({ sessionId, policyVersionId: 1 });

  return { file, events: new DrizzleEventLogRepository(database), sessionId, turnId: turn.id };
}

afterEach(async () => {
  for (const db of openConnections.splice(0)) {
    db.close();
  }

  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

/** The ids of the session and its turn, which the other process's write and the refusal name. */
type Ids = { sessionId: string; turnId: string };

// Another process on the same file is another connection in a worker thread (`holdWriteLock`).
// Outside a handler's transaction the append still checks and inserts in one transaction of its
// own, which begins immediate: it waits for the other process's write, then sees what it committed.
// A check outside that transaction would read the turn still in progress, and the insert would then
// land in a turn or a session that had ended.
describe('DrizzleEventLogRepository against another process', () => {
  it.each([
    {
      change: 'fails the turn',
      sql: "UPDATE turns SET status = 'failed' WHERE id = ?",
      idOf: ({ turnId }: Ids) => turnId,
      refusal: ({ turnId }: Ids) => `Turn ${turnId} has already failed`
    },
    {
      change: 'ends the session',
      sql: "UPDATE sessions SET status = 'closed' WHERE id = ?",
      idOf: ({ sessionId }: Ids) => sessionId,
      refusal: ({ sessionId }: Ids) => `Session ${sessionId} has ended`
    }
  ])(
    'refuses an event when the other process $change while the append waits, and appends nothing',
    async ({ sql, idOf, refusal }) => {
      const { file, events, sessionId, turnId } = await openSessionInFile();
      const ids = { sessionId, turnId };
      const other = await holdWriteLock(file, { sql, params: [idOf(ids)], holdAfterSignalMs: 100 });

      // The other process commits 100 ms after this signal, while the append waits for its lock.
      other.signal();
      expect(() =>
        events.append(
          sessionId,
          'gm_roll',
          { total: 18 },
          { visibility: 'gm_hidden', turn: { turnId, policyVersionId: 1 } }
        )
      ).toThrow(refusal(ids));
      await other.released;

      expect(events.listRecent(sessionId)).toEqual([]);
    }
  );
});
