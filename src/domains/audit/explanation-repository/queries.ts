import type { OwnerAuditEntry } from '../types.js';
import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery, type RowQuery } from '#infra/db/row-query.js';
import {
  EXPLANATION_COLUMNS,
  explanationRowSchema,
  hydrateOwnerAuditEntry,
  type ExplanationRow
} from './rows.js';

/** Explanation reads, prepared once. */
export class ExplanationQueries {
  private readonly selectBySession: RowQuery<ExplanationRow>;
  private readonly selectByTurn: RowQuery<ExplanationRow>;

  constructor(db: GameDb) {
    this.selectBySession = prepareRowQuery(db, {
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
    this.selectByTurn = prepareRowQuery(db, {
      label: 'turn explanation',
      row: explanationRowSchema,
      sql: `SELECT
               ${EXPLANATION_COLUMNS}
             FROM turn_explanations
             WHERE turn_id = ?
             ORDER BY created_at ASC,
               event_log_id ASC`
    });
  }

  listBySession(sessionId: string): OwnerAuditEntry[] {
    return this.selectBySession.all(sessionId).map(hydrateOwnerAuditEntry);
  }

  listByTurn(turnId: string): OwnerAuditEntry[] {
    return this.selectByTurn.all(turnId).map(hydrateOwnerAuditEntry);
  }
}
