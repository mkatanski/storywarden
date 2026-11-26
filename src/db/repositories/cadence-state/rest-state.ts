import type { GameDb } from '../../database.js';

// Rest states and the session's active rest.
export function createRestStateRepository(db: GameDb) {
  return {
    upsertRestState(input: {
      restStateId: string;
      sessionId: string;
      restKindId: string;
      status: 'in_progress' | 'completed' | 'interrupted';
      metadataJson: string;
    }) {
      db.prepare(
        `INSERT INTO rest_states (
           rest_state_id,
           session_id,
           rest_kind_id,
           status,
           metadata_json
         ) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(rest_state_id) DO UPDATE SET
           rest_kind_id = excluded.rest_kind_id,
           status = excluded.status,
           metadata_json = excluded.metadata_json`
      ).run(input.restStateId, input.sessionId, input.restKindId, input.status, input.metadataJson);
    },
    getActiveRestState(sessionId: string) {
      return (
        (db
          .prepare(
            `SELECT
               rest_state_id AS restStateId,
               session_id AS sessionId,
               rest_kind_id AS restKindId,
               status,
               metadata_json AS metadataJson
             FROM rest_states
             WHERE
               rest_state_id = (
                 SELECT active_rest_state_id
                 FROM session_cadence_state
                 WHERE session_id = ?
               )
               AND status = 'in_progress'`
          )
          .get(sessionId) as
          | {
              restStateId: string;
              sessionId: string;
              restKindId: string;
              status: 'in_progress' | 'completed' | 'interrupted';
              metadataJson: string;
            }
          | undefined) ?? null
      );
    }
  };
}
