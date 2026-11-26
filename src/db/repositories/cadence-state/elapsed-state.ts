import type { ProgressionScopeType } from '../../../cadence/types.js';
import type { GameDb } from '../../database.js';

// Elapsed-time totals per scope and unit.
export function createElapsedStateRepository(db: GameDb) {
  return {
    addElapsed(input: {
      scopeType: ProgressionScopeType;
      scopeId: string;
      unit: string;
      amount: number;
    }) {
      db.prepare(
        `INSERT INTO progression_elapsed_state (
           scope_type,
           scope_id,
           unit,
           total_amount
         ) VALUES (?, ?, ?, ?)
         ON CONFLICT(scope_type, scope_id, unit) DO UPDATE SET
           total_amount = progression_elapsed_state.total_amount + excluded.total_amount`
      ).run(input.scopeType, input.scopeId, input.unit, input.amount);
    },
    getElapsed(input: { scopeType: ProgressionScopeType; scopeId: string; unit: string }) {
      return (
        (db
          .prepare(
            `SELECT
               scope_type AS scopeType,
               scope_id AS scopeId,
               unit,
               total_amount AS totalAmount
             FROM progression_elapsed_state
             WHERE scope_type = ? AND scope_id = ? AND unit = ?`
          )
          .get(input.scopeType, input.scopeId, input.unit) as
          | {
              scopeType: ProgressionScopeType;
              scopeId: string;
              unit: string;
              totalAmount: number;
            }
          | undefined) ?? null
      );
    },
    listElapsedBySession(sessionId: string) {
      return db
        .prepare(
          `SELECT
             scope_type AS scopeType,
             scope_id AS scopeId,
             unit,
             total_amount AS totalAmount
           FROM progression_elapsed_state
           WHERE
             (scope_type = 'session' AND scope_id = ?)
             OR (
               scope_type = 'encounter'
               AND scope_id IN (
                 SELECT encounter_id
                 FROM encounter_states
                 WHERE session_id = ?
               )
             )
             OR (
               scope_type = 'combatant'
               AND scope_id IN (
                 SELECT combatant_id
                 FROM encounter_combatant_states
                 WHERE encounter_id IN (
                   SELECT encounter_id
                   FROM encounter_states
                   WHERE session_id = ?
                 )
               )
             )
             OR (
               scope_type = 'character'
               AND scope_id IN (
                 SELECT id
                 FROM runtime_characters
                 WHERE campaign_id = (
                   SELECT campaign_id
                   FROM sessions
                   WHERE id = ?
                 )
               )
             )
           ORDER BY scope_type, scope_id, unit`
        )
        .all(sessionId, sessionId, sessionId, sessionId);
    }
  };
}
