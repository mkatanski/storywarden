import { z } from 'zod';
import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery } from '#infra/db/row-query.js';

const travelStatusSchema = z.enum(['active', 'ended']);

const travelStateRowSchema = z.object({
  travelStateId: z.string(),
  sessionId: z.string(),
  paceId: z.string(),
  status: travelStatusSchema,
  metadataJson: z.string()
});

// Travel states and the session's active travel.
export function createTravelStateRepository(db: GameDb) {
  const selectActiveTravel = prepareRowQuery(db, {
    label: 'travel state',
    row: travelStateRowSchema,
    sql: `SELECT
               travel_state_id AS travelStateId,
               session_id AS sessionId,
               pace_id AS paceId,
               status,
               metadata_json AS metadataJson
             FROM travel_states
             WHERE
               travel_state_id = (
                 SELECT active_travel_state_id
                 FROM session_cadence_state
                 WHERE session_id = ?
               )
               AND status = 'active'`
  });

  return {
    upsertTravelState(input: {
      travelStateId: string;
      sessionId: string;
      paceId: string;
      status: z.infer<typeof travelStatusSchema>;
      metadataJson: string;
    }) {
      db.prepare(
        `INSERT INTO travel_states (
           travel_state_id,
           session_id,
           pace_id,
           status,
           metadata_json
         ) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(travel_state_id) DO UPDATE SET
           pace_id = excluded.pace_id,
           status = excluded.status,
           metadata_json = excluded.metadata_json`
      ).run(input.travelStateId, input.sessionId, input.paceId, input.status, input.metadataJson);
    },
    getActiveTravelState(sessionId: string) {
      return selectActiveTravel.get(sessionId) ?? null;
    }
  };
}
