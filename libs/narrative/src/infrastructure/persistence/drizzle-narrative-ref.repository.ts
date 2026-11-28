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
  RegisteredNarrativeRef,
  type RegisteredNarrativeRefData
} from '../../domain/registered-narrative-ref';
import { NarrativeRefRepository } from '../../application/ports/narrative-ref.repository';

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

/** A stored ref without its timestamps, as the aggregate holds it. */
function refDataOf(row: NarrativeRefRow): RegisteredNarrativeRefData {
  return {
    campaignId: row.campaignId,
    refKind: row.refKind,
    refId: row.refId,
    displayName: row.displayName,
    status: row.status,
    metadataJson: row.metadataJson
  };
}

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

  override load(
    campaignId: string,
    refKind: 'npc' | 'location',
    refId: string
  ): RegisteredNarrativeRef | null {
    const row = this.get(campaignId, refKind, refId);

    return row && RegisteredNarrativeRef.restore(refDataOf(row));
  }

  override save(ref: RegisteredNarrativeRef): void {
    const data = ref.toData();

    runStatement(
      this.db
        .insert(campaignNarrativeRefs)
        .values({
          campaignId: data.campaignId,
          refKind: data.refKind,
          refId: data.refId,
          displayName: data.displayName,
          status: data.status,
          metadataJson: data.metadataJson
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
}
