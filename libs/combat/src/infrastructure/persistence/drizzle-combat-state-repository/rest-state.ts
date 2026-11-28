import { and, eq, sql } from 'drizzle-orm';
import {
  restStates,
  runStatement,
  selectRow,
  sessionCadenceState,
  type DrizzleDb
} from '@storywarden/core/database';
import { restStateRowSchema, type RestState } from '../../../domain/read-models/combat-state.types';

const restRow = { label: 'rest state', row: restStateRowSchema };

const REST_COLUMNS = {
  restStateId: restStates.restStateId,
  sessionId: restStates.sessionId,
  restKindId: restStates.restKindId,
  status: restStates.status,
  metadataJson: restStates.metadataJson
};

/** Rest states and the session's active rest. */
export class RestStateTable {
  constructor(private readonly db: DrizzleDb) {}

  upsert(input: RestState): void {
    runStatement(
      this.db
        .insert(restStates)
        .values({
          restStateId: input.restStateId,
          sessionId: input.sessionId,
          restKindId: input.restKindId,
          status: input.status,
          metadataJson: input.metadataJson
        })
        .onConflictDoUpdate({
          target: restStates.restStateId,
          set: {
            restKindId: sql`excluded.rest_kind_id`,
            status: sql`excluded.status`,
            metadataJson: sql`excluded.metadata_json`
          },
          // A rest id is global: a write never takes over another session's rest.
          setWhere: sql`${restStates.sessionId} = excluded.session_id`
        })
    );
  }

  get(restStateId: string): RestState | null {
    return (
      selectRow(
        this.db
          .select(REST_COLUMNS)
          .from(restStates)
          .where(eq(restStates.restStateId, restStateId)),
        restRow
      ) ?? null
    );
  }

  /** The rest that `session_cadence_state` points at, while it is still in progress. */
  getActive(sessionId: string): RestState | null {
    return (
      selectRow(
        this.db
          .select(REST_COLUMNS)
          .from(restStates)
          .where(
            and(
              eq(
                restStates.restStateId,
                this.db
                  .select({ activeRestStateId: sessionCadenceState.activeRestStateId })
                  .from(sessionCadenceState)
                  .where(eq(sessionCadenceState.sessionId, sessionId))
              ),
              eq(restStates.status, 'in_progress')
            )
          ),
        restRow
      ) ?? null
    );
  }
}
