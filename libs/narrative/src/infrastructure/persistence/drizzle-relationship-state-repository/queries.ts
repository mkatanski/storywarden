import { and, desc, eq } from 'drizzle-orm';
import {
  relationshipStates,
  selectRow,
  selectRows,
  type DrizzleDb
} from '@storywarden/core/database';
import type { RelationshipStateRow } from '../../../domain/relationship-state.types';
import type { RelationshipNaturalKey } from '../../../application/ports/relationship-state.repository';
import { RELATIONSHIP_STATE_COLUMNS, relationshipStateRow } from './rows';

/** Relationship reads. */
export class RelationshipStateQueries {
  constructor(private readonly db: DrizzleDb) {}

  get(id: string): RelationshipStateRow | null {
    return (
      selectRow(
        this.db
          .select(RELATIONSHIP_STATE_COLUMNS)
          .from(relationshipStates)
          .where(eq(relationshipStates.id, id)),
        relationshipStateRow
      ) ?? null
    );
  }

  /** The active relationship with the natural key: the index allows at most one. */
  getActiveByNaturalKey(key: RelationshipNaturalKey): RelationshipStateRow | null {
    return (
      selectRow(
        this.db
          .select(RELATIONSHIP_STATE_COLUMNS)
          .from(relationshipStates)
          .where(
            and(
              eq(relationshipStates.campaignId, key.campaignId),
              eq(relationshipStates.kind, key.kind),
              eq(relationshipStates.sourceRefKind, key.source.kind),
              eq(relationshipStates.sourceRefId, key.source.id),
              eq(relationshipStates.targetRefKind, key.target.kind),
              eq(relationshipStates.targetRefId, key.target.id),
              eq(relationshipStates.status, 'active')
            )
          ),
        relationshipStateRow
      ) ?? null
    );
  }

  listByCampaign(campaignId: string): RelationshipStateRow[] {
    return selectRows(
      this.db
        .select(RELATIONSHIP_STATE_COLUMNS)
        .from(relationshipStates)
        .where(eq(relationshipStates.campaignId, campaignId))
        .orderBy(desc(relationshipStates.updatedAt), desc(relationshipStates.id)),
      relationshipStateRow
    );
  }
}
