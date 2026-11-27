import { z } from 'zod';
import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery, type RowQuery } from '#infra/db/row-query.js';

const sessionCadenceRowSchema = z.object({
  sessionId: z.string(),
  activeEncounterId: z.string().nullable(),
  activeTravelStateId: z.string().nullable(),
  activeRestStateId: z.string().nullable(),
  lastProgressionSequence: z.number().int()
});

export type SessionCadenceState = z.infer<typeof sessionCadenceRowSchema>;

/**
 * Per-session cadence pointers: the active encounter, travel and rest, and the last applied
 * sequence.
 */
export class SessionStateTable {
  private readonly selectSession: RowQuery<SessionCadenceState>;

  constructor(private readonly db: GameDb) {
    this.selectSession = prepareRowQuery(db, {
      label: 'session cadence state',
      row: sessionCadenceRowSchema,
      sql: `SELECT
               session_id AS sessionId,
               active_encounter_id AS activeEncounterId,
               active_travel_state_id AS activeTravelStateId,
               active_rest_state_id AS activeRestStateId,
               last_progression_sequence AS lastProgressionSequence
             FROM session_cadence_state
             WHERE session_id = ?`
    });
  }

  upsert(input: SessionCadenceState): void {
    this.db
      .prepare(
        `INSERT INTO session_cadence_state (
           session_id,
           active_encounter_id,
           active_travel_state_id,
           active_rest_state_id,
           last_progression_sequence
         ) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(session_id) DO UPDATE SET
           active_encounter_id = excluded.active_encounter_id,
           active_travel_state_id = excluded.active_travel_state_id,
           active_rest_state_id = excluded.active_rest_state_id,
           last_progression_sequence = excluded.last_progression_sequence`
      )
      .run(
        input.sessionId,
        input.activeEncounterId,
        input.activeTravelStateId,
        input.activeRestStateId,
        input.lastProgressionSequence
      );
  }

  get(sessionId: string): SessionCadenceState | null {
    return this.selectSession.get(sessionId) ?? null;
  }
}
