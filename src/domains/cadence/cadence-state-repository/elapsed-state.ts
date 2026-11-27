import { z } from 'zod';
import { progressionScopeTypeSchema } from '../progression-records.js';
import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery, type RowQuery } from '#infra/db/row-query.js';

const elapsedRowSchema = z.object({
  scopeType: progressionScopeTypeSchema,
  scopeId: z.string(),
  unit: z.string(),
  totalAmount: z.number().int()
});

export type ElapsedState = z.infer<typeof elapsedRowSchema>;

/** One scope's elapsed-time total for one unit. */
export type ElapsedKey = Omit<ElapsedState, 'totalAmount'>;

/** Adds `amount` to the scope's total for the unit. */
export type ElapsedIncrement = ElapsedKey & { amount: number };

/** Elapsed-time totals per scope and unit. */
export class ElapsedStateTable {
  private readonly selectElapsed: RowQuery<ElapsedState>;
  private readonly selectElapsedBySession: RowQuery<ElapsedState>;

  constructor(private readonly db: GameDb) {
    this.selectElapsed = prepareRowQuery(db, {
      label: 'elapsed time',
      row: elapsedRowSchema,
      sql: `SELECT
            scope_type AS scopeType,
            scope_id AS scopeId,
            unit,
            total_amount AS totalAmount
          FROM progression_elapsed_state
          WHERE scope_type = ? AND scope_id = ? AND unit = ?`
    });
    this.selectElapsedBySession = prepareRowQuery(db, {
      label: 'elapsed time',
      row: elapsedRowSchema,
      sql: `SELECT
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
    });
  }

  add(input: ElapsedIncrement): void {
    this.db
      .prepare(
        `INSERT INTO progression_elapsed_state (
           scope_type,
           scope_id,
           unit,
           total_amount
         ) VALUES (?, ?, ?, ?)
         ON CONFLICT(scope_type, scope_id, unit) DO UPDATE SET
           total_amount = progression_elapsed_state.total_amount + excluded.total_amount`
      )
      .run(input.scopeType, input.scopeId, input.unit, input.amount);
  }

  get(input: ElapsedKey): ElapsedState | null {
    return this.selectElapsed.get(input.scopeType, input.scopeId, input.unit) ?? null;
  }

  listBySession(sessionId: string): ElapsedState[] {
    return this.selectElapsedBySession.all(sessionId, sessionId, sessionId, sessionId);
  }
}
