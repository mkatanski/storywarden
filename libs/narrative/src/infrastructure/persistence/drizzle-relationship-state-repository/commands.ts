import { eq, sql } from 'drizzle-orm';
import { relationshipStates, runStatement, type DrizzleDb } from '@storywarden/core/database';
import type { RelationshipState } from '../../../domain/relationship-state';

/** Relationship writes. They open no transaction of their own. */
export class RelationshipStateCommands {
  constructor(private readonly db: DrizzleDb) {}

  /**
   * Inserts a new relationship. A second active relationship with the same natural key fails on
   * the `idx_relationship_states_one_active_per_key` index.
   */
  add(relationship: RelationshipState): void {
    const data = relationship.toData();

    runStatement(
      this.db.insert(relationshipStates).values({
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
    );
  }

  /** Updates what may change on a stored relationship, found by its id. */
  save(relationship: RelationshipState): void {
    const data = relationship.toData();

    runStatement(
      this.db
        .update(relationshipStates)
        .set({
          summary: data.summary,
          promotion: data.promotion,
          status: data.status,
          strengthValue: data.strengthValue,
          rankKey: data.rankKey,
          updatedAt: sql`CURRENT_TIMESTAMP`
        })
        .where(eq(relationshipStates.id, data.id))
    );
  }
}
