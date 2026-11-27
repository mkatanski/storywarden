import { runInTransaction, type GameDb } from '#infra/db/database.js';
import type { OwnerAuditEntry } from './types.js';
import {
  ExplanationCommands,
  type CreateExplanationInput
} from './explanation-repository/commands.js';
import { ExplanationQueries } from './explanation-repository/queries.js';

export type { CreateExplanationInput } from './explanation-repository/commands.js';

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

/** Migration wrapper for SW-65: tests still call it. Removed with the other `createX` wrappers. */
export function createExplanationRepository(db: GameDb): ExplanationRepository {
  return new SqliteExplanationRepository(db);
}
