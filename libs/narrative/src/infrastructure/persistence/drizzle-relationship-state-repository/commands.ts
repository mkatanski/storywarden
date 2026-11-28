import { sql } from 'drizzle-orm';
import { relationshipStates, runStatement, type DrizzleDb } from '@storywarden/core/database';
import type { RelationshipState } from '../../../domain/relationship-state';

/** Relationship writes. They open no transaction of their own. */
export class RelationshipStateCommands {
  constructor(private readonly db: DrizzleDb) {}

  /** Inserts the relationship, or updates the one with the same natural key. */
  save(relationship: RelationshipState): void {
    const data = relationship.toData();

    runStatement(
      this.db
        .insert(relationshipStates)
        .values({
          id: data.id,
          campaignId: data.campaignId,
          kind: data.kind,
          sourceRefKind: data.sourceRefKind,
          sourceRefId: data.sourceRefId,
          targetRefKind: data.targetRefKind,
          targetRefId: data.targetRefId,
          summary: data.summary,
          visibility: data.visibility,
          promotion: data.promotion,
          status: data.status,
          strengthValue: data.strengthValue,
          rankKey: data.rankKey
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
  }
}
