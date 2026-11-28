import { runInTransaction, type GameDb } from '@storywarden/core/database';
import type { OwnerAuditEntry } from '../../domain/audit.types';
import {
  ExplanationCommands,
  type CreateExplanationInput
} from './sqlite-explanation-repository/commands';
import { ExplanationQueries } from './sqlite-explanation-repository/queries';

export type { CreateExplanationInput } from './sqlite-explanation-repository/commands';

/** Structured explanations of hidden mechanics, each linked to one event of a recorded turn. */
export interface ExplanationRepository {
  create(input: CreateExplanationInput): OwnerAuditEntry;
  /** Newest first. */
  listBySession(sessionId: string): OwnerAuditEntry[];
  /** Oldest first. */
  listByTurn(turnId: string): OwnerAuditEntry[];
}

export class SqliteExplanationRepository implements ExplanationRepository {
  private readonly queries: ExplanationQueries;
  private readonly commands: ExplanationCommands;

  constructor(private readonly db: GameDb) {
    this.queries = new ExplanationQueries(db);
    this.commands = new ExplanationCommands(db);
  }

  create(input: CreateExplanationInput): OwnerAuditEntry {
    return runInTransaction(this.db, () => this.commands.create(input));
  }

  listBySession(sessionId: string): OwnerAuditEntry[] {
    return this.queries.listBySession(sessionId);
  }

  listByTurn(turnId: string): OwnerAuditEntry[] {
    return this.queries.listByTurn(turnId);
  }
}
