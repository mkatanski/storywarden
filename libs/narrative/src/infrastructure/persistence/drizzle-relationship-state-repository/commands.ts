import { and, eq, sql } from 'drizzle-orm';
import {
  relationshipStates,
  runStatement,
  selectRow,
  type DrizzleDb
} from '@storywarden/core/database';
import type {
  NarrativePromotion,
  RelationshipStateRow
} from '../../../domain/relationship-state.types';
import type { UpsertRelationshipStateInput } from '../../../application/ports/relationship-state.repository';
import { RELATIONSHIP_STATE_COLUMNS, relationshipStateRow } from './rows';

/** Relationship writes. They open no transaction of their own. */
export class RelationshipStateCommands {
  constructor(private readonly db: DrizzleDb) {}

  /** Inserts or updates the relationship by its natural key, then reads the stored row back. */
  upsert(input: UpsertRelationshipStateInput): RelationshipStateRow {
    runStatement(
      this.db
        .insert(relationshipStates)
        .values({
          id: input.id,
          campaignId: input.campaignId,
          kind: input.kind,
          sourceRefKind: input.sourceRefKind,
          sourceRefId: input.sourceRefId,
          targetRefKind: input.targetRefKind,
          targetRefId: input.targetRefId,
          summary: input.summary,
          visibility: input.visibility,
          promotion: input.promotion,
          status: input.status,
          strengthValue: input.strengthValue ?? null,
          rankKey: input.rankKey ?? null
        })
        .onConflictDoUpdate({
          target: [
            relationshipStates.campaignId,
            relationshipStates.kind,
            relationshipStates.sourceRefKind,
            relationshipStates.sourceRefId,
            relationshipStates.targetRefKind,
            relationshipStates.targetRefId
          ],
          set: {
            summary: sql`excluded.summary`,
            visibility: sql`excluded.visibility`,
            promotion: sql`excluded.promotion`,
            status: sql`excluded.status`,
            strengthValue: sql`excluded.strength_value`,
            rankKey: sql`excluded.rank_key`,
            updatedAt: sql`CURRENT_TIMESTAMP`
          }
        })
    );

    const stored = selectRow(
      this.db
        .select(RELATIONSHIP_STATE_COLUMNS)
        .from(relationshipStates)
        .where(
          and(
            eq(relationshipStates.campaignId, input.campaignId),
            eq(relationshipStates.kind, input.kind),
            eq(relationshipStates.sourceRefKind, input.sourceRefKind),
            eq(relationshipStates.sourceRefId, input.sourceRefId),
            eq(relationshipStates.targetRefKind, input.targetRefKind),
            eq(relationshipStates.targetRefId, input.targetRefId)
          )
        ),
      relationshipStateRow
    );

    if (!stored) {
      throw new Error(`Relationship state ${input.id} was not stored`);
    }

    return stored;
  }

  updatePromotion(id: string, promotion: NarrativePromotion): void {
    runStatement(
      this.db
        .update(relationshipStates)
        .set({ promotion, updatedAt: sql`CURRENT_TIMESTAMP` })
        .where(eq(relationshipStates.id, id))
    );
  }

  updateStatus(id: string, status: 'active' | 'retired' | 'superseded'): void {
    runStatement(
      this.db
        .update(relationshipStates)
        .set({ status, updatedAt: sql`CURRENT_TIMESTAMP` })
        .where(eq(relationshipStates.id, id))
    );
  }
}
