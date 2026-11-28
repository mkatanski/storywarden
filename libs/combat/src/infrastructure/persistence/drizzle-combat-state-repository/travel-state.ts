import { and, eq, sql } from 'drizzle-orm';
import {
  runStatement,
  selectRow,
  sessionCadenceState,
  travelStates,
  type DrizzleDb
} from '@storywarden/core/database';
import {
  travelStateRowSchema,
  type TravelState
} from '../../../domain/read-models/combat-state.types';

const travelRow = { label: 'travel state', row: travelStateRowSchema };

const TRAVEL_COLUMNS = {
  travelStateId: travelStates.travelStateId,
  sessionId: travelStates.sessionId,
  paceId: travelStates.paceId,
  status: travelStates.status,
  metadataJson: travelStates.metadataJson
};

/** Travel states and the session's active travel. */
export class TravelStateTable {
  constructor(private readonly db: DrizzleDb) {}

  upsert(input: TravelState): void {
    runStatement(
      this.db
        .insert(travelStates)
        .values({
          travelStateId: input.travelStateId,
          sessionId: input.sessionId,
          paceId: input.paceId,
          status: input.status,
          metadataJson: input.metadataJson
        })
        .onConflictDoUpdate({
          target: travelStates.travelStateId,
          set: {
            paceId: sql`excluded.pace_id`,
            status: sql`excluded.status`,
            metadataJson: sql`excluded.metadata_json`
          },
          // A travel id is global: a write never takes over another session's travel.
          setWhere: sql`${travelStates.sessionId} = excluded.session_id`
        })
    );
  }

  get(travelStateId: string): TravelState | null {
    return (
      selectRow(
        this.db
          .select(TRAVEL_COLUMNS)
          .from(travelStates)
          .where(eq(travelStates.travelStateId, travelStateId)),
        travelRow
      ) ?? null
    );
  }

  /** The travel that `session_cadence_state` points at, while it is still active. */
  getActive(sessionId: string): TravelState | null {
    return (
      selectRow(
        this.db
          .select(TRAVEL_COLUMNS)
          .from(travelStates)
          .where(
            and(
              eq(
                travelStates.travelStateId,
                this.db
                  .select({ activeTravelStateId: sessionCadenceState.activeTravelStateId })
                  .from(sessionCadenceState)
                  .where(eq(sessionCadenceState.sessionId, sessionId))
              ),
              eq(travelStates.status, 'active')
            )
          ),
        travelRow
      ) ?? null
    );
  }
}
