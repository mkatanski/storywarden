import type { GameDb } from '../database.js';
import type { OwnerAuditEntry } from '../../audit/types.js';
import {
  createExplanation,
  prepareCreateExplanationLookups,
  type CreateExplanationInput
} from './explanation/commands.js';
import { prepareExplanationQueries } from './explanation/queries.js';

export function createExplanationRepository(db: GameDb) {
  const queries = prepareExplanationQueries(db);
  const lookups = prepareCreateExplanationLookups(db);
  const createExplanationTransaction = db.transaction((input: CreateExplanationInput) =>
    createExplanation(db, lookups, input)
  );

  return {
    create(input: CreateExplanationInput): OwnerAuditEntry {
      return createExplanationTransaction(input);
    },
    listBySession(sessionId: string): OwnerAuditEntry[] {
      return queries.listExplanationsBySession(sessionId);
    },
    listByTurn(turnId: string): OwnerAuditEntry[] {
      return queries.listExplanationsByTurn(turnId);
    }
  };
}
