import { z } from 'zod';
import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery, type RowQuery } from '#infra/db/row-query.js';

const slotStateSchema = z.enum(['open', 'consumed', 'unavailable']);

const combatantSlotRowSchema = z.object({
  slotKey: z.string(),
  state: slotStateSchema
});

export type CombatantSlotState = z.infer<typeof combatantSlotRowSchema>;

/** Action slot states per encounter combatant. */
export class CombatantSlotStateTable {
  private readonly selectSlots: RowQuery<CombatantSlotState>;

  constructor(private readonly db: GameDb) {
    this.selectSlots = prepareRowQuery(db, {
      label: 'combatant slot',
      row: combatantSlotRowSchema,
      sql: `SELECT
             slot_key AS slotKey,
             state
           FROM combatant_slot_states
           WHERE encounter_id = ? AND combatant_id = ?
           ORDER BY slot_key`
    });
  }

  replace(encounterId: string, combatantId: string, slots: CombatantSlotState[]): void {
    this.db
      .prepare('DELETE FROM combatant_slot_states WHERE encounter_id = ? AND combatant_id = ?')
      .run(encounterId, combatantId);

    for (const slot of slots) {
      this.db
        .prepare(
          `INSERT INTO combatant_slot_states (
             encounter_id,
             combatant_id,
             slot_key,
             state
           ) VALUES (?, ?, ?, ?)`
        )
        .run(encounterId, combatantId, slot.slotKey, slot.state);
    }
  }

  list(encounterId: string, combatantId: string): CombatantSlotState[] {
    return this.selectSlots.all(encounterId, combatantId);
  }
}
