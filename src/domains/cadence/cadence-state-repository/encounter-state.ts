import { z } from 'zod';
import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery } from '#infra/db/row-query.js';

const encounterStatusSchema = z.enum(['active', 'ended']);

const encounterRowSchema = z.object({
  encounterId: z.string(),
  sessionId: z.string(),
  status: encounterStatusSchema,
  activeCombatantId: z.string().nullable(),
  activeTurnNumber: z.number().int(),
  initiativeOrderVersion: z.number().int().nullable()
});

// Encounter rows: status, the active combatant and turn, and the initiative order version.
export function createEncounterStateRepository(db: GameDb) {
  const selectEncounter = prepareRowQuery(db, {
    label: 'encounter state',
    row: encounterRowSchema,
    sql: `SELECT
               encounter_id AS encounterId,
               session_id AS sessionId,
               status,
               active_combatant_id AS activeCombatantId,
               active_turn_number AS activeTurnNumber,
               initiative_order_version AS initiativeOrderVersion
             FROM encounter_states
             WHERE encounter_id = ?`
  });

  return {
    upsertEncounter(input: {
      encounterId: string;
      sessionId: string;
      status: z.infer<typeof encounterStatusSchema>;
      activeCombatantId: string | null;
      activeTurnNumber: number;
      initiativeOrderVersion: number | null;
    }) {
      db.prepare(
        `INSERT INTO encounter_states (
           encounter_id,
           session_id,
           status,
           active_combatant_id,
           active_turn_number,
           initiative_order_version
         ) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(encounter_id) DO UPDATE SET
           status = excluded.status,
           active_combatant_id = excluded.active_combatant_id,
           active_turn_number = excluded.active_turn_number,
           initiative_order_version = excluded.initiative_order_version`
      ).run(
        input.encounterId,
        input.sessionId,
        input.status,
        input.activeCombatantId,
        input.activeTurnNumber,
        input.initiativeOrderVersion
      );
    },
    getEncounter(encounterId: string) {
      return selectEncounter.get(encounterId) ?? null;
    }
  };
}
