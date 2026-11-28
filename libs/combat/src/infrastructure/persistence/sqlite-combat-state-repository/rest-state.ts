import { type GameDb, prepareRowQuery, type RowQuery } from '@storywarden/core/database';
import { restStateRowSchema, type RestState } from '../../../domain/combat-state.types';

/** Rest states and the session's active rest. */
export class RestStateTable {
  private readonly selectActiveRest: RowQuery<RestState>;

  constructor(private readonly db: GameDb) {
    this.selectActiveRest = prepareRowQuery(db, {
      label: 'rest state',
      row: restStateRowSchema,
      sql: `SELECT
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
    });
  }

  upsert(input: RestState): void {
    this.db
      .prepare(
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
      )
      .run(input.restStateId, input.sessionId, input.restKindId, input.status, input.metadataJson);
  }

  getActive(sessionId: string): RestState | null {
    return this.selectActiveRest.get(sessionId) ?? null;
  }
}
