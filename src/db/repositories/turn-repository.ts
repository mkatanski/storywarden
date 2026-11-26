import type { GameDb } from '../database.js';
import {
  completeTurn,
  failTurn,
  recordGmResponseEventId,
  startTurn,
  type CompleteTurnInput,
  type FailTurnInput,
  type RecordGmResponseEventIdInput,
  type StartTurnInput
} from './turn/commands.js';
import { getLatestTurnForSession, getTurn } from './turn/queries.js';
import type { TurnRecord } from './turn/rows.js';

export type { TurnRecord } from './turn/rows.js';

export function createTurnRepository(db: GameDb) {
  const startTurnTransaction = db.transaction((input: StartTurnInput) => startTurn(db, input));

  const completeTurnTransaction = db.transaction((input: CompleteTurnInput) => {
    completeTurn(db, input);
  });

  const recordGmResponseEventIdTransaction = db.transaction(
    (input: RecordGmResponseEventIdInput) => {
      recordGmResponseEventId(db, input);
    }
  );

  const failTurnTransaction = db.transaction((input: FailTurnInput) => {
    failTurn(db, input);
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
      return getTurn(db, id);
    },
    getLatestForSession(sessionId: string): TurnRecord | null {
      return getLatestTurnForSession(db, sessionId);
    }
  };
}
