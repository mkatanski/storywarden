import type { OwnerAuditEntry } from '../../../audit/types.js';
import type { GameDb } from '../../database.js';
import { prepareRowQuery } from '../../row-query.js';
import { EXPLANATION_COLUMNS, explanationRowSchema, hydrateOwnerAuditEntry } from './rows.js';

/** Explanation reads, prepared once when the repository is created. */
export function prepareExplanationQueries(db: GameDb) {
  const selectBySession = prepareRowQuery(db, {
    label: 'turn explanation',
    row: explanationRowSchema,
    sql: `SELECT
             ${EXPLANATION_COLUMNS}
           FROM turn_explanations
           JOIN turns ON turns.id = turn_explanations.turn_id
           WHERE turns.session_id = ?
           ORDER BY turn_explanations.created_at DESC,
             turn_explanations.event_log_id DESC`
  });
  const selectByTurn = prepareRowQuery(db, {
    label: 'turn explanation',
    row: explanationRowSchema,
    sql: `SELECT
             ${EXPLANATION_COLUMNS}
           FROM turn_explanations
           WHERE turn_id = ?
           ORDER BY created_at ASC,
             event_log_id ASC`
  });

  return {
    listExplanationsBySession(sessionId: string): OwnerAuditEntry[] {
      return selectBySession.all(sessionId).map(hydrateOwnerAuditEntry);
    },
    listExplanationsByTurn(turnId: string): OwnerAuditEntry[] {
      return selectByTurn.all(turnId).map(hydrateOwnerAuditEntry);
    }
  };
}
