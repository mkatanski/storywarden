import type { OwnerAuditEntry } from '../../../audit/types.js';
import type { GameDb } from '../../database.js';
import { EXPLANATION_COLUMNS, hydrateOwnerAuditEntry, type ExplanationRow } from './rows.js';

export function listExplanationsBySession(db: GameDb, sessionId: string): OwnerAuditEntry[] {
  const rows = db
    .prepare(
      `SELECT
             ${EXPLANATION_COLUMNS}
           FROM turn_explanations
           JOIN turns ON turns.id = turn_explanations.turn_id
           WHERE turns.session_id = ?
           ORDER BY turn_explanations.created_at DESC,
             turn_explanations.event_log_id DESC`
    )
    .all(sessionId) as ExplanationRow[];

  return rows.map(hydrateOwnerAuditEntry);
}

export function listExplanationsByTurn(db: GameDb, turnId: string): OwnerAuditEntry[] {
  const rows = db
    .prepare(
      `SELECT
             ${EXPLANATION_COLUMNS}
           FROM turn_explanations
           WHERE turn_id = ?
           ORDER BY created_at ASC,
             event_log_id ASC`
    )
    .all(turnId) as ExplanationRow[];

  return rows.map(hydrateOwnerAuditEntry);
}
