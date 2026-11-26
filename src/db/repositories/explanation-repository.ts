import type { GameDb } from '../database.js';
import type { OwnerAuditEntry } from '../../audit/types.js';
import { createExplanation, type CreateExplanationInput } from './explanation/commands.js';
import { listExplanationsBySession, listExplanationsByTurn } from './explanation/queries.js';

export function createExplanationRepository(db: GameDb) {
  const createExplanationTransaction = db.transaction((input: CreateExplanationInput) =>
    createExplanation(db, input)
  );

  return {
    create(input: CreateExplanationInput): OwnerAuditEntry {
      return createExplanationTransaction(input);
    },
    listBySession(sessionId: string): OwnerAuditEntry[] {
      return listExplanationsBySession(db, sessionId);
    },
    listByTurn(turnId: string): OwnerAuditEntry[] {
      return listExplanationsByTurn(db, turnId);
    }
  };
}
