import { Injectable } from '@nestjs/common';
import { GameDatabase, runInTransaction, type GameDb } from '@storywarden/core/database';
import type { OwnerAuditEntry } from '../../domain/audit.types';
import {
  ExplanationRepository,
  type CreateExplanationInput
} from '../../application/ports/explanation.repository';
import { ExplanationCommands } from './sqlite-explanation-repository/commands';
import { ExplanationQueries } from './sqlite-explanation-repository/queries';

/** The turn explanations in `turn_explanations`, on the connection `DatabaseModule` provides. */
@Injectable()
export class SqliteExplanationRepository extends ExplanationRepository {
  private readonly db: GameDb;
  private readonly queries: ExplanationQueries;
  private readonly commands: ExplanationCommands;

  constructor(database: GameDatabase) {
    super();
    this.db = database.connection;
    this.queries = new ExplanationQueries(this.db);
    this.commands = new ExplanationCommands(this.db);
  }

  override create(input: CreateExplanationInput): OwnerAuditEntry {
    return runInTransaction(this.db, () => this.commands.create(input));
  }

  override listBySession(sessionId: string): OwnerAuditEntry[] {
    return this.queries.listBySession(sessionId);
  }

  override listByTurn(turnId: string): OwnerAuditEntry[] {
    return this.queries.listByTurn(turnId);
  }
}
