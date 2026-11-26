import type { RuntimeSubjectRef } from '../../../runtime-subjects/types.js';
import type { GameDb } from '../../database.js';

// Encounter combatant rosters, including initiative placement.
export function createCombatantStateRepository(db: GameDb) {
  return {
    replaceCombatants(
      encounterId: string,
      combatants: Array<{
        combatantId: string;
        subject: RuntimeSubjectRef;
        characterId: string | null;
        displayName: string;
        sideKey: string | null;
        participationStatus: 'active' | 'removed' | 'defeated';
        initiativeRank: number | null;
        initiativeScore: number | null;
        tieBreaker: number | null;
      }>
    ) {
      db.prepare('DELETE FROM encounter_combatant_states WHERE encounter_id = ?').run(encounterId);

      for (const combatant of combatants) {
        db.prepare(
          `INSERT INTO encounter_combatant_states (
             encounter_id,
             combatant_id,
             subject_kind,
             subject_id,
             character_id,
             display_name,
             side_key,
             participation_status,
             initiative_rank,
             initiative_score,
             tie_breaker
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          encounterId,
          combatant.combatantId,
          combatant.subject.kind,
          combatant.subject.id,
          combatant.characterId,
          combatant.displayName,
          combatant.sideKey,
          combatant.participationStatus,
          combatant.initiativeRank,
          combatant.initiativeScore,
          combatant.tieBreaker
        );
      }
    },
    listEncounterCombatants(encounterId: string): Array<{
      combatantId: string;
      encounterId: string;
      subject: RuntimeSubjectRef;
      characterId: string | null;
      displayName: string;
      sideKey: string | null;
      participationStatus: 'active' | 'removed' | 'defeated';
      initiativeRank: number | null;
      initiativeScore: number | null;
      tieBreaker: number | null;
    }> {
      const rows = db
        .prepare(
          `SELECT
             combatant_id AS combatantId,
             encounter_id AS encounterId,
             subject_kind AS subjectKind,
             subject_id AS subjectId,
             character_id AS characterId,
             display_name AS displayName,
             side_key AS sideKey,
             participation_status AS participationStatus,
             initiative_rank AS initiativeRank,
             initiative_score AS initiativeScore,
             tie_breaker AS tieBreaker
           FROM encounter_combatant_states
           WHERE encounter_id = ?
           ORDER BY initiative_rank, display_name, combatant_id`
        )
        .all(encounterId) as Array<{
        combatantId: string;
        encounterId: string;
        subjectKind: RuntimeSubjectRef['kind'];
        subjectId: string;
        characterId: string | null;
        displayName: string;
        sideKey: string | null;
        participationStatus: 'active' | 'removed' | 'defeated';
        initiativeRank: number | null;
        initiativeScore: number | null;
        tieBreaker: number | null;
      }>;

      return rows.map((combatant) => ({
        combatantId: combatant.combatantId,
        encounterId: combatant.encounterId,
        subject: {
          kind: combatant.subjectKind,
          id: combatant.subjectId
        },
        characterId:
          combatant.subjectKind === 'character' ? combatant.subjectId : combatant.characterId,
        displayName: combatant.displayName,
        sideKey: combatant.sideKey,
        participationStatus: combatant.participationStatus,
        initiativeRank: combatant.initiativeRank,
        initiativeScore: combatant.initiativeScore,
        tieBreaker: combatant.tieBreaker
      }));
    }
  };
}
