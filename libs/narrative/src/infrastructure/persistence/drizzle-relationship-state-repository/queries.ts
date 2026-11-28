import { desc, eq } from 'drizzle-orm';
import {
  relationshipStates,
  selectRow,
  selectRows,
  type DrizzleDb
} from '@storywarden/core/database';
import type { RelationshipStateRow } from '../../../domain/relationship-state.types';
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
