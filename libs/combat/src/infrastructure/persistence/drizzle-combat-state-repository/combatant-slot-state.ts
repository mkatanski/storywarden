import { and, eq } from 'drizzle-orm';
import {
  combatantSlotStates,
  runStatement,
  selectRows,
  type DrizzleDb
} from '@storywarden/core/database';
import {
  combatantSlotRowSchema,
  type CombatantSlotState
} from '../../../domain/read-models/combat-state.types';

const combatantSlotRow = { label: 'combatant slot', row: combatantSlotRowSchema };

/** Action slot states per encounter combatant. */
export class CombatantSlotStateTable {
  constructor(private readonly db: DrizzleDb) {}

  replace(encounterId: string, combatantId: string, slots: CombatantSlotState[]): void {
    runStatement(
      this.db
        .delete(combatantSlotStates)
        .where(
          and(
            eq(combatantSlotStates.encounterId, encounterId),
            eq(combatantSlotStates.combatantId, combatantId)
          )
        )
    );

    for (const slot of slots) {
      runStatement(
        this.db.insert(combatantSlotStates).values({
          encounterId,
          combatantId,
          slotKey: slot.slotKey,
          state: slot.state
        })
      );
    }
  }

  list(encounterId: string, combatantId: string): CombatantSlotState[] {
    return selectRows(
      this.db
        .select({ slotKey: combatantSlotStates.slotKey, state: combatantSlotStates.state })
        .from(combatantSlotStates)
        .where(
          and(
            eq(combatantSlotStates.encounterId, encounterId),
            eq(combatantSlotStates.combatantId, combatantId)
          )
        )
        .orderBy(combatantSlotStates.slotKey),
      combatantSlotRow
    );
  }
}
