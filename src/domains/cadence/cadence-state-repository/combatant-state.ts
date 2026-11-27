import { z } from 'zod';
import { runtimeSubjectKindSchema, type RuntimeSubjectRef } from '#domains/actors/index.js';
import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery, type RowQuery } from '#infra/db/row-query.js';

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

type CombatantRow = z.infer<typeof combatantRowSchema>;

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

/** A prepared write statement; the roster writes only run their statements. */
type WriteStatement = Pick<ReturnType<GameDb['prepare']>, 'run'>;

/** Encounter combatant rosters, including initiative placement. */
export class CombatantStateTable {
  private readonly selectCombatants: RowQuery<CombatantRow>;
  private readonly deleteCombatant: WriteStatement;
  private readonly upsertCombatant: WriteStatement;

  constructor(db: GameDb) {
    this.selectCombatants = prepareRowQuery(db, {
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
    });
    this.deleteCombatant = db.prepare(
      'DELETE FROM encounter_combatant_states WHERE encounter_id = ? AND combatant_id = ?'
    );
    this.upsertCombatant = db.prepare(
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
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(encounter_id, combatant_id) DO UPDATE SET
         subject_kind = excluded.subject_kind,
         subject_id = excluded.subject_id,
         display_name = excluded.display_name,
         side_key = excluded.side_key,
         participation_status = excluded.participation_status,
         initiative_rank = excluded.initiative_rank,
         initiative_score = excluded.initiative_score,
         tie_breaker = excluded.tie_breaker`
    );
  }

  /**
   * Makes `combatants` the encounter's roster. Only the combatants that leave are deleted, which
   * deletes their action slots with them; the others are updated in place. Deleting a combatant
   * that stays would delete its slots too: the slot table's foreign key is deferred, but SQLite
   * runs its cascade at once. A roster that names a combatant id twice is refused before anything
   * is written, since the upsert would merge the two into one row.
   */
  replace(
    encounterId: string,
    combatants: Array<Omit<EncounterCombatantState, 'encounterId'>>
  ): void {
    const stayingIds = new Set<string>();

    for (const { combatantId } of combatants) {
      if (stayingIds.has(combatantId)) {
        throw new Error(`Encounter ${encounterId} roster repeats the combatant id ${combatantId}`);
      }

      stayingIds.add(combatantId);
    }

    for (const { combatantId } of this.selectCombatants.all(encounterId)) {
      if (!stayingIds.has(combatantId)) {
        this.deleteCombatant.run(encounterId, combatantId);
      }
    }

    for (const combatant of combatants) {
      this.upsertCombatant.run(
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
  }

  list(encounterId: string): EncounterCombatantState[] {
    const rows = this.selectCombatants.all(encounterId);

    return rows.map(({ subjectKind, subjectId, ...combatant }) => ({
      ...combatant,
      subject: { kind: subjectKind, id: subjectId }
    }));
  }
}
