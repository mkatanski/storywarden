import { z } from 'zod';
import { progressionScopeTypeSchema } from '../../../cadence/progression-records.js';
import type { ProgressionScopeType } from '../../../cadence/types.js';
import type { GameDb } from '../../database.js';
import { prepareRowQuery } from '../../row-query.js';

const counterRowSchema = z.object({
  scopeType: progressionScopeTypeSchema,
  scopeId: z.string(),
  counterKey: z.string(),
  value: z.number().int()
});

// Cadence counter values (rounds and other steps) per scope.
export function createCounterStateRepository(db: GameDb) {
  return {
    setCounter(input: {
      scopeType: ProgressionScopeType;
      scopeId: string;
      counterKey: string;
      value: number;
    }) {
      db.prepare(
        `INSERT INTO progression_counter_state (
           scope_type,
           scope_id,
           counter_key,
           value
         ) VALUES (?, ?, ?, ?)
         ON CONFLICT(scope_type, scope_id, counter_key) DO UPDATE SET
           value = excluded.value`
      ).run(input.scopeType, input.scopeId, input.counterKey, input.value);
    },
    getCounter(input: { scopeType: ProgressionScopeType; scopeId: string; counterKey: string }) {
      return (
        prepareRowQuery(db, {
          label: 'cadence counter',
          row: counterRowSchema,
          sql: `SELECT
                  scope_type AS scopeType,
                  scope_id AS scopeId,
                  counter_key AS counterKey,
                  value
                FROM progression_counter_state
                WHERE scope_type = ? AND scope_id = ? AND counter_key = ?`
        }).get(input.scopeType, input.scopeId, input.counterKey) ?? null
      );
    },
    listCountersBySession(sessionId: string) {
      return prepareRowQuery(db, {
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
      }).all(sessionId, sessionId, sessionId, sessionId);
    }
  };
}
