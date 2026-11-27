import { z } from 'zod';
import { progressionScopeTypeSchema } from '../progression-records.js';
import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery, type RowQuery } from '#infra/db/row-query.js';

const counterRowSchema = z.object({
  scopeType: progressionScopeTypeSchema,
  scopeId: z.string(),
  counterKey: z.string(),
  value: z.number().int()
});

export type CounterState = z.infer<typeof counterRowSchema>;

/** One scope's value of one counter. */
export type CounterKey = Omit<CounterState, 'value'>;

/** Cadence counter values (rounds and other steps) per scope. */
export class CounterStateTable {
  private readonly selectCounter: RowQuery<CounterState>;
  private readonly selectCountersBySession: RowQuery<CounterState>;

  constructor(private readonly db: GameDb) {
    this.selectCounter = prepareRowQuery(db, {
      label: 'cadence counter',
      row: counterRowSchema,
      sql: `SELECT
            scope_type AS scopeType,
            scope_id AS scopeId,
            counter_key AS counterKey,
            value
          FROM progression_counter_state
          WHERE scope_type = ? AND scope_id = ? AND counter_key = ?`
    });
    this.selectCountersBySession = prepareRowQuery(db, {
      label: 'cadence counter',
      row: counterRowSchema,
      sql: `SELECT
            scope_type AS scopeType,
            scope_id AS scopeId,
            counter_key AS counterKey,
            value
          FROM progression_counter_state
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
          ORDER BY scope_type, scope_id, counter_key`
    });
  }

  set(input: CounterState): void {
    this.db
      .prepare(
        `INSERT INTO progression_counter_state (
           scope_type,
           scope_id,
           counter_key,
           value
         ) VALUES (?, ?, ?, ?)
         ON CONFLICT(scope_type, scope_id, counter_key) DO UPDATE SET
           value = excluded.value`
      )
      .run(input.scopeType, input.scopeId, input.counterKey, input.value);
  }

  get(input: CounterKey): CounterState | null {
    return this.selectCounter.get(input.scopeType, input.scopeId, input.counterKey) ?? null;
  }

  listBySession(sessionId: string): CounterState[] {
    return this.selectCountersBySession.all(sessionId, sessionId, sessionId, sessionId);
  }
}
