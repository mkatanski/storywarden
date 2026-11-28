import { runInTransaction, type GameDb } from '@storywarden/core/database';
import {
  TurnCommands,
  type CompleteTurnInput,
  type FailTurnInput,
  type RecordGmResponseEventIdInput,
  type StartTurnInput
} from './sqlite-turn-repository/commands';
import { TurnQueries } from './sqlite-turn-repository/queries';
import type { StartedTurn, TurnRecord } from './sqlite-turn-repository/rows';

export type {
  CompleteTurnInput,
  FailTurnInput,
  RecordGmResponseEventIdInput,
  StartTurnInput
} from './sqlite-turn-repository/commands';
export type { StartedTurn, TurnRecord } from './sqlite-turn-repository/rows';

/**
 * The turns of every session. A turn links the player input and the GM response events, and pins
 * the policy version that was active when it started.
 */
export interface TurnRepository {
  start(input: StartTurnInput): StartedTurn;
  complete(input: CompleteTurnInput): void;
  recordGmResponseEventId(input: RecordGmResponseEventIdInput): void;
  /** Marks an in-progress turn failed; a string is the turn id. */
  fail(input: string | FailTurnInput): void;
  get(id: string): TurnRecord | null;
  getLatestForSession(sessionId: string): TurnRecord | null;
}

export class SqliteTurnRepository implements TurnRepository {
  private readonly queries: TurnQueries;
  private readonly commands: TurnCommands;

  constructor(private readonly db: GameDb) {
    this.queries = new TurnQueries(db);
    this.commands = new TurnCommands(db);
  }

  start(input: StartTurnInput): StartedTurn {
    return runInTransaction(this.db, () => this.commands.start(input));
  }

  complete(input: CompleteTurnInput): void {
    runInTransaction(this.db, () => {
      this.commands.complete(input);
    });
  }

  recordGmResponseEventId(input: RecordGmResponseEventIdInput): void {
    runInTransaction(this.db, () => {
      this.commands.recordGmResponseEventId(input);
    });
  }

  fail(input: string | FailTurnInput): void {
    const failure = typeof input === 'string' ? { id: input } : input;

    runInTransaction(this.db, () => {
      this.commands.fail(failure);
    });
  }

  get(id: string): TurnRecord | null {
    return this.queries.get(id);
  }

  getLatestForSession(sessionId: string): TurnRecord | null {
    return this.queries.getLatestForSession(sessionId);
  }
}
