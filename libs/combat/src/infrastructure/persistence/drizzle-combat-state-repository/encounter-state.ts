import { eq, sql } from 'drizzle-orm';
import {
  encounterStates,
  runStatement,
  selectRow,
  type DrizzleDb
} from '@storywarden/core/database';
import {
  encounterRowSchema,
  type EncounterState
} from '../../../domain/read-models/combat-state.types';

const encounterRow = { label: 'encounter state', row: encounterRowSchema };

/** Encounter rows: status, the active combatant and turn, and the initiative order version. */
export class EncounterStateTable {
  constructor(private readonly db: DrizzleDb) {}

  upsert(input: EncounterState): void {
    runStatement(
      this.db
        .insert(encounterStates)
        .values({
          encounterId: input.encounterId,
          sessionId: input.sessionId,
          status: input.status,
          activeCombatantId: input.activeCombatantId,
          activeTurnNumber: input.activeTurnNumber,
          initiativeOrderVersion: input.initiativeOrderVersion
        })
        .onConflictDoUpdate({
          target: encounterStates.encounterId,
          set: {
            status: sql`excluded.status`,
            activeCombatantId: sql`excluded.active_combatant_id`,
            activeTurnNumber: sql`excluded.active_turn_number`,
            initiativeOrderVersion: sql`excluded.initiative_order_version`
          },
          // An encounter id is global: a write never takes over another session's encounter.
          setWhere: sql`${encounterStates.sessionId} = excluded.session_id`
        })
    );
  }

  get(encounterId: string): EncounterState | null {
    return (
      selectRow(
        this.db
          .select({
            encounterId: encounterStates.encounterId,
            sessionId: encounterStates.sessionId,
            status: encounterStates.status,
            activeCombatantId: encounterStates.activeCombatantId,
            activeTurnNumber: encounterStates.activeTurnNumber,
            initiativeOrderVersion: encounterStates.initiativeOrderVersion
          })
          .from(encounterStates)
          .where(eq(encounterStates.encounterId, encounterId)),
        encounterRow
      ) ?? null
    );
  }
}
