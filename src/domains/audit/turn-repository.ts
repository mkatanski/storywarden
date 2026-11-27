import type { GameDb } from '#infra/db/database.js';
import {
  completeTurn,
  failTurn,
  prepareTurnCommandLookups,
  recordGmResponseEventId,
  startTurn,
  type CompleteTurnInput,
  type FailTurnInput,
  type RecordGmResponseEventIdInput,
  type StartTurnInput
} from './turn-repository/commands.js';
import { prepareTurnQueries } from './turn-repository/queries.js';
import type { TurnRecord } from './turn-repository/rows.js';

export type { TurnRecord } from './turn-repository/rows.js';

export function createTurnRepository(db: GameDb) {
  const queries = prepareTurnQueries(db);
  const lookups = prepareTurnCommandLookups(db);
  const startTurnTransaction = db.transaction((input: StartTurnInput) =>
    startTurn(db, lookups, input)
  );

  const completeTurnTransaction = db.transaction((input: CompleteTurnInput) => {
    completeTurn(db, lookups, input);
  });

  const recordGmResponseEventIdTransaction = db.transaction(
    (input: RecordGmResponseEventIdInput) => {
      recordGmResponseEventId(db, lookups, input);
    }
  );

  const failTurnTransaction = db.transaction((input: FailTurnInput) => {
    failTurn(db, lookups, input);
  });

  return {
    start(input: StartTurnInput) {
      return startTurnTransaction(input);
    },
    complete(input: CompleteTurnInput) {
      completeTurnTransaction(input);
    },
    recordGmResponseEventId(input: RecordGmResponseEventIdInput) {
      recordGmResponseEventIdTransaction(input);
    },
    fail(input: string | FailTurnInput) {
      failTurnTransaction(typeof input === 'string' ? { id: input } : input);
    },
    get(id: string): TurnRecord | null {
      return queries.getTurn(id);
    },
    getLatestForSession(sessionId: string): TurnRecord | null {
      return queries.getLatestTurnForSession(sessionId);
    }
  };
}
