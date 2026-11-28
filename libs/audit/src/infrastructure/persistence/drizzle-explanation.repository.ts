import { Injectable } from '@nestjs/common';
import { DrizzleDatabase, runInTransaction, type DrizzleDb } from '@storywarden/core/database';
import type { OwnerAuditEntry } from '../../domain/audit.types';
import {
  ExplanationRepository,
  type CreateExplanationInput
} from '../../application/ports/explanation.repository';
import { ExplanationCommands } from './drizzle-explanation-repository/commands';
import { ExplanationQueries } from './drizzle-explanation-repository/queries';

/** The turn explanations in `turn_explanations`, on the Drizzle client `DatabaseModule` provides. */
@Injectable()
export class DrizzleExplanationRepository extends ExplanationRepository {
  private readonly db: DrizzleDb;
  private readonly queries: ExplanationQueries;
  private readonly commands: ExplanationCommands;

  constructor(database: DrizzleDatabase) {
    super();
    this.db = database.db;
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
