import { z } from 'zod';
import {
  runtimeSubjectKindSchema,
  type RuntimeSubjectRef
} from '../../../runtime-subjects/types.js';
import type { GameDb } from '../../database.js';
import { prepareRowQuery } from '../../row-query.js';

const participationStatusSchema = z.enum(['active', 'removed', 'defeated']);

const combatantRowSchema = z.object({
  combatantId: z.string(),
  encounterId: z.string(),
  subjectKind: runtimeSubjectKindSchema,
  subjectId: z.string(),
  displayName: z.string(),
  sideKey: z.string().nullable(),
  participationStatus: participationStatusSchema,
  initiativeRank: z.number().int().nullable(),
  initiativeScore: z.number().int().nullable(),
  tieBreaker: z.number().int().nullable()
});

export type EncounterCombatantState = {
  combatantId: string;
  encounterId: string;
  subject: RuntimeSubjectRef;
  displayName: string;
  sideKey: string | null;
  participationStatus: z.infer<typeof participationStatusSchema>;
  initiativeRank: number | null;
  initiativeScore: number | null;
  tieBreaker: number | null;
};

// Encounter combatant rosters, including initiative placement.
export function createCombatantStateRepository(db: GameDb) {
  return {
    replaceCombatants(
      encounterId: string,
      combatants: Array<Omit<EncounterCombatantState, 'encounterId'>>
    ) {
      db.prepare('DELETE FROM encounter_combatant_states WHERE encounter_id = ?').run(encounterId);

      for (const combatant of combatants) {
        db.prepare(
          `INSERT INTO encounter_combatant_states (
             encounter_id,
             combatant_id,
             subject_kind,
             subject_id,
             display_name,
             side_key,
             participation_status,
             initiative_rank,
             initiative_score,
             tie_breaker
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          encounterId,
          combatant.combatantId,
          combatant.subject.kind,
          combatant.subject.id,
          combatant.displayName,
          combatant.sideKey,
          combatant.participationStatus,
          combatant.initiativeRank,
          combatant.initiativeScore,
          combatant.tieBreaker
        );
      }
    },
    listEncounterCombatants(encounterId: string): EncounterCombatantState[] {
      const rows = prepareRowQuery(db, {
        label: 'encounter combatant',
        row: combatantRowSchema,
        sql: `SELECT
                combatant_id AS combatantId,
                encounter_id AS encounterId,
                subject_kind AS subjectKind,
                subject_id AS subjectId,
                display_name AS displayName,
                side_key AS sideKey,
                participation_status AS participationStatus,
                initiative_rank AS initiativeRank,
                initiative_score AS initiativeScore,
                tie_breaker AS tieBreaker
              FROM encounter_combatant_states
              WHERE encounter_id = ?
              ORDER BY initiative_rank, display_name, combatant_id`
      }).all(encounterId);

      return rows.map(({ subjectKind, subjectId, ...combatant }) => ({
        ...combatant,
        subject: { kind: subjectKind, id: subjectId }
      }));
    }
  };
}
