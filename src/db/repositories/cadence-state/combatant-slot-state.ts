import type { GameDb } from '../../database.js';

// Action slot states per encounter combatant.
export function createCombatantSlotStateRepository(db: GameDb) {
  return {
    replaceCombatantSlots(
      encounterId: string,
      combatantId: string,
      slots: Array<{
        slotKey: string;
        state: 'open' | 'consumed' | 'unavailable';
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
      return db
        .prepare(
          `SELECT
             slot_key AS slotKey,
             state
           FROM combatant_slot_states
           WHERE encounter_id = ? AND combatant_id = ?
           ORDER BY slot_key`
        )
        .all(encounterId, combatantId) as Array<{
        slotKey: string;
        state: 'open' | 'consumed' | 'unavailable';
      }>;
    }
  };
}
