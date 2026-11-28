import { eq, sql } from 'drizzle-orm';
import {
  runStatement,
  selectRow,
  sessionCadenceState,
  type DrizzleDb
} from '@storywarden/core/database';
import {
  sessionCombatRowSchema,
  type SessionCombatState
} from '../../../domain/read-models/combat-state.types';

const sessionRow = { label: 'session cadence state', row: sessionCombatRowSchema };

/**
 * Per-session combat pointers: the active encounter, travel and rest, and the last applied
 * sequence.
 */
export class SessionStateTable {
  constructor(private readonly db: DrizzleDb) {}

  upsert(input: SessionCombatState): void {
    runStatement(
      this.db
        .insert(sessionCadenceState)
        .values({
          sessionId: input.sessionId,
          activeEncounterId: input.activeEncounterId,
          activeTravelStateId: input.activeTravelStateId,
          activeRestStateId: input.activeRestStateId,
          lastProgressionSequence: input.lastProgressionSequence
        })
        .onConflictDoUpdate({
          target: sessionCadenceState.sessionId,
          set: {
            activeEncounterId: sql`excluded.active_encounter_id`,
            activeTravelStateId: sql`excluded.active_travel_state_id`,
            activeRestStateId: sql`excluded.active_rest_state_id`,
            lastProgressionSequence: sql`excluded.last_progression_sequence`
          }
        })
    );
  }

  get(sessionId: string): SessionCombatState | null {
    return (
      selectRow(
        this.db
          .select({
            sessionId: sessionCadenceState.sessionId,
            activeEncounterId: sessionCadenceState.activeEncounterId,
            activeTravelStateId: sessionCadenceState.activeTravelStateId,
            activeRestStateId: sessionCadenceState.activeRestStateId,
            lastProgressionSequence: sessionCadenceState.lastProgressionSequence
          })
          .from(sessionCadenceState)
          .where(eq(sessionCadenceState.sessionId, sessionId)),
        sessionRow
      ) ?? null
    );
  }
}
