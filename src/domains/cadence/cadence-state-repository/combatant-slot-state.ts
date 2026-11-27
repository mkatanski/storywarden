import { z } from 'zod';
import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery } from '#infra/db/row-query.js';

const slotStateSchema = z.enum(['open', 'consumed', 'unavailable']);

const combatantSlotRowSchema = z.object({
  slotKey: z.string(),
  state: slotStateSchema
});

// Action slot states per encounter combatant.
export function createCombatantSlotStateRepository(db: GameDb) {
  const selectSlots = prepareRowQuery(db, {
    label: 'combatant slot',
    row: combatantSlotRowSchema,
    sql: `SELECT
             slot_key AS slotKey,
             state
           FROM combatant_slot_states
           WHERE encounter_id = ? AND combatant_id = ?
           ORDER BY slot_key`
  });

  return {
    replaceCombatantSlots(
      encounterId: string,
      combatantId: string,
      slots: Array<{
        slotKey: string;
        state: z.infer<typeof slotStateSchema>;
      }>
    ) {
      db.prepare(
        'DELETE FROM combatant_slot_states WHERE encounter_id = ? AND combatant_id = ?'
      ).run(encounterId, combatantId);

      for (const slot of slots) {
        db.prepare(
          `INSERT INTO combatant_slot_states (
             encounter_id,
             combatant_id,
             slot_key,
             state
           ) VALUES (?, ?, ?, ?)`
        ).run(encounterId, combatantId, slot.slotKey, slot.state);
      }
    },
    listCombatantSlots(encounterId: string, combatantId: string) {
      return selectSlots.all(encounterId, combatantId);
    }
  };
}
