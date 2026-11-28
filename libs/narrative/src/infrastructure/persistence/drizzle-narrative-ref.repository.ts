import { Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import {
  campaignNarrativeRefs,
  DrizzleDatabase,
  runStatement,
  selectRow,
  selectRows,
  type DrizzleDb
} from '@storywarden/core/database';
import { narrativeRefRowSchema, type NarrativeRefRow } from '../../domain/narrative-ref.types';
import {
  NarrativeRefRepository,
  type UpdateNarrativeRefStatusInput,
  type UpsertNarrativeRefInput
} from '../../application/ports/narrative-ref.repository';

const narrativeRefRow = { label: 'narrative ref', row: narrativeRefRowSchema };

const NARRATIVE_REF_COLUMNS = {
  campaignId: campaignNarrativeRefs.campaignId,
  refKind: campaignNarrativeRefs.refKind,
  refId: campaignNarrativeRefs.refId,
  displayName: campaignNarrativeRefs.displayName,
  status: campaignNarrativeRefs.status,
  metadataJson: campaignNarrativeRefs.metadataJson,
  createdAt: campaignNarrativeRefs.createdAt,
  updatedAt: campaignNarrativeRefs.updatedAt
};

/**
 * The narrative refs in the `campaign_narrative_refs` table, on the Drizzle client
 * `DatabaseModule` provides.
 */
@Injectable()
export class DrizzleNarrativeRefRepository extends NarrativeRefRepository {
  private readonly db: DrizzleDb;

  constructor(database: DrizzleDatabase) {
    super();
    this.db = database.db;
  }

  override upsert(input: UpsertNarrativeRefInput): void {
    runStatement(
      this.db
        .insert(campaignNarrativeRefs)
        .values({
          campaignId: input.campaignId,
          refKind: input.refKind,
          refId: input.refId,
          displayName: input.displayName,
          status: input.status,
          metadataJson: input.metadataJson
        })
        .onConflictDoUpdate({
          target: [
            campaignNarrativeRefs.campaignId,
            campaignNarrativeRefs.refKind,
            campaignNarrativeRefs.refId
          ],
          set: {
            displayName: sql`excluded.display_name`,
            status: sql`excluded.status`,
            metadataJson: sql`excluded.metadata_json`,
            updatedAt: sql`CURRENT_TIMESTAMP`
          }
        })
    );
  }

  override get(
    campaignId: string,
    refKind: 'npc' | 'location',
    refId: string
  ): NarrativeRefRow | null {
    return (
      selectRow(
        this.db
          .select(NARRATIVE_REF_COLUMNS)
          .from(campaignNarrativeRefs)
          .where(
            and(
              eq(campaignNarrativeRefs.campaignId, campaignId),
              eq(campaignNarrativeRefs.refKind, refKind),
              eq(campaignNarrativeRefs.refId, refId)
            )
          ),
        narrativeRefRow
      ) ?? null
    );
  }

  override listByCampaign(campaignId: string): NarrativeRefRow[] {
    return selectRows(
      this.db
        .select(NARRATIVE_REF_COLUMNS)
        .from(campaignNarrativeRefs)
        .where(eq(campaignNarrativeRefs.campaignId, campaignId))
        .orderBy(campaignNarrativeRefs.refKind, campaignNarrativeRefs.refId),
      narrativeRefRow
    );
  }

  override updateStatus(input: UpdateNarrativeRefStatusInput): void {
    runStatement(
      this.db
        .update(campaignNarrativeRefs)
        .set({ status: input.status, updatedAt: sql`CURRENT_TIMESTAMP` })
        .where(
          and(
            eq(campaignNarrativeRefs.campaignId, input.campaignId),
            eq(campaignNarrativeRefs.refKind, input.refKind),
            eq(campaignNarrativeRefs.refId, input.refId)
          )
        )
    );
  }
}
