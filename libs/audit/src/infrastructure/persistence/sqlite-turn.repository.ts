import { Injectable } from '@nestjs/common';
import { GameDatabase, runInTransaction, type GameDb } from '@storywarden/core/database';
import type { StartedTurn, TurnRecord } from '../../domain/turn.types';
import {
  TurnRepository,
  type CompleteTurnInput,
  type FailTurnInput,
  type RecordGmResponseEventIdInput,
  type StartTurnInput
} from '../../application/ports/turn.repository';
import { TurnCommands } from './sqlite-turn-repository/commands';
import { TurnQueries } from './sqlite-turn-repository/queries';

/** The turns in the `turns` table, on the connection `DatabaseModule` provides. */
@Injectable()
export class SqliteTurnRepository extends TurnRepository {
  private readonly db: GameDb;
  private readonly queries: TurnQueries;
  private readonly commands: TurnCommands;

  constructor(database: GameDatabase) {
    super();
    this.db = database.connection;
    this.queries = new TurnQueries(this.db);
    this.commands = new TurnCommands(this.db);
  }

  override start(input: StartTurnInput): StartedTurn {
    return runInTransaction(this.db, () => this.commands.start(input));
  }

  override complete(input: CompleteTurnInput): void {
    runInTransaction(this.db, () => {
      this.commands.complete(input);
    });
  }

  override recordGmResponseEventId(input: RecordGmResponseEventIdInput): void {
    runInTransaction(this.db, () => {
      this.commands.recordGmResponseEventId(input);
    });
  }

  override fail(input: string | FailTurnInput): void {
    const failure = typeof input === 'string' ? { id: input } : input;

    runInTransaction(this.db, () => {
      this.commands.fail(failure);
    });
  }

  override get(id: string): TurnRecord | null {
    return this.queries.get(id);
  }

  override getLatestForSession(sessionId: string): TurnRecord | null {
    return this.queries.getLatestForSession(sessionId);
  }
}
