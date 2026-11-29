import { Injectable } from '@nestjs/common';
import { DrizzleDatabase, runInTransaction, type DrizzleDb } from '@storywarden/core/database';
import type { StartedTurn, TurnRecord } from '../../domain/turn.types';
import {
  TurnRepository,
  type CompleteTurnInput,
  type FailTurnInput,
  type RecordGmResponseEventIdInput,
  type StartTurnInput
} from '../../application/ports/turn.repository';
import { TurnCommands } from './drizzle-turn-repository/commands';
import { TurnQueries } from './drizzle-turn-repository/queries';

/** The turns in the `turns` table, on the Drizzle client `DatabaseModule` provides. */
@Injectable()
export class DrizzleTurnRepository extends TurnRepository {
  private readonly db: DrizzleDb;
  private readonly queries: TurnQueries;
  private readonly commands: TurnCommands;

  constructor(database: DrizzleDatabase) {
    super();
    this.db = database.db;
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

  override listInProgress(sessionId: string): TurnRecord[] {
    return this.queries.listInProgress(sessionId);
  }
}
