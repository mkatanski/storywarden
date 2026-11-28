import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { runtimeSubjectKindSchema } from '@storywarden/shared/domain';
import {
  encounterCombatantStates,
  runStatement,
  selectRows,
  type DrizzleDb
} from '@storywarden/core/database';
import {
  participationStatusSchema,
  type EncounterCombatantState
} from '../../../domain/read-models/combat-state.types';

const combatantRow = {
  label: 'encounter combatant',
  row: z.object({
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
  })
};

type CombatantRow = z.infer<typeof combatantRow.row>;

/** Encounter combatant rosters, including initiative placement. */
export class CombatantStateTable {
  constructor(private readonly db: DrizzleDb) {}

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

    for (const { combatantId } of this.selectRoster(encounterId)) {
      if (!stayingIds.has(combatantId)) {
        runStatement(
          this.db
            .delete(encounterCombatantStates)
            .where(
              and(
                eq(encounterCombatantStates.encounterId, encounterId),
                eq(encounterCombatantStates.combatantId, combatantId)
              )
            )
        );
      }
    }

    for (const combatant of combatants) {
      this.upsert(encounterId, combatant);
    }
  }

  /** Writes the combatant's row; an existing row is updated in place, so its slots stay. */
  upsert(encounterId: string, combatant: Omit<EncounterCombatantState, 'encounterId'>): void {
    runStatement(
      this.db
        .insert(encounterCombatantStates)
        .values({
          encounterId,
          combatantId: combatant.combatantId,
          subjectKind: combatant.subject.kind,
          subjectId: combatant.subject.id,
          displayName: combatant.displayName,
          sideKey: combatant.sideKey,
          participationStatus: combatant.participationStatus,
          initiativeRank: combatant.initiativeRank,
          initiativeScore: combatant.initiativeScore,
          tieBreaker: combatant.tieBreaker
        })
        .onConflictDoUpdate({
          target: [encounterCombatantStates.encounterId, encounterCombatantStates.combatantId],
          set: {
            subjectKind: sql`excluded.subject_kind`,
            subjectId: sql`excluded.subject_id`,
            displayName: sql`excluded.display_name`,
            sideKey: sql`excluded.side_key`,
            participationStatus: sql`excluded.participation_status`,
            initiativeRank: sql`excluded.initiative_rank`,
            initiativeScore: sql`excluded.initiative_score`,
            tieBreaker: sql`excluded.tie_breaker`
          }
        })
    );
  }

  list(encounterId: string): EncounterCombatantState[] {
    return this.selectRoster(encounterId).map(({ subjectKind, subjectId, ...combatant }) => ({
      ...combatant,
      subject: { kind: subjectKind, id: subjectId }
    }));
  }

  private selectRoster(encounterId: string): CombatantRow[] {
    return selectRows(
      this.db
        .select({
          combatantId: encounterCombatantStates.combatantId,
          encounterId: encounterCombatantStates.encounterId,
          subjectKind: encounterCombatantStates.subjectKind,
          subjectId: encounterCombatantStates.subjectId,
          displayName: encounterCombatantStates.displayName,
          sideKey: encounterCombatantStates.sideKey,
          participationStatus: encounterCombatantStates.participationStatus,
          initiativeRank: encounterCombatantStates.initiativeRank,
          initiativeScore: encounterCombatantStates.initiativeScore,
          tieBreaker: encounterCombatantStates.tieBreaker
        })
        .from(encounterCombatantStates)
        .where(eq(encounterCombatantStates.encounterId, encounterId))
        .orderBy(
          encounterCombatantStates.initiativeRank,
          encounterCombatantStates.displayName,
          encounterCombatantStates.combatantId
        ),
      combatantRow
    );
  }
}
