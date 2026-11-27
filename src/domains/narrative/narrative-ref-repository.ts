import { z } from 'zod';
import type { GameDb } from '#infra/db/database.js';
import { prepareRowQuery, type RowQuery } from '#infra/db/row-query.js';

const narrativeRefRowSchema = z.object({
  campaignId: z.string(),
  refKind: z.enum(['npc', 'location']),
  refId: z.string(),
  displayName: z.string(),
  status: z.enum(['active', 'retired']),
  metadataJson: z.string(),
  createdAt: z.string(),
  updatedAt: z.string()
});

export type NarrativeRefRow = z.infer<typeof narrativeRefRowSchema>;

export type UpsertNarrativeRefInput = {
  campaignId: string;
  refKind: 'npc' | 'location';
  refId: string;
  displayName: string;
  status: 'active' | 'retired';
  metadataJson: string;
};

export type UpdateNarrativeRefStatusInput = {
  campaignId: string;
  refKind: 'npc' | 'location';
  refId: string;
  status: 'active' | 'retired';
};

/**
 * The NPCs and locations each campaign has registered as narrative refs, keyed by campaign, ref
 * kind and ref id. Characters and the campaign itself are refs too, but live in their own tables.
 */
export interface NarrativeRefRepository {
  /** Inserts the ref, or updates the display name, status and metadata of the existing one. */
  upsert(input: UpsertNarrativeRefInput): void;
  get(campaignId: string, refKind: 'npc' | 'location', refId: string): NarrativeRefRow | null;
  /** Ordered by ref kind, then ref id. */
  listByCampaign(campaignId: string): NarrativeRefRow[];
  updateStatus(input: UpdateNarrativeRefStatusInput): void;
}

export class SqliteNarrativeRefRepository implements NarrativeRefRepository {
  private readonly selectOne: RowQuery<NarrativeRefRow>;
  private readonly selectByCampaign: RowQuery<NarrativeRefRow>;

  constructor(private readonly db: GameDb) {
    this.selectOne = prepareRowQuery(db, {
      label: 'narrative ref',
      row: narrativeRefRowSchema,
      sql: `SELECT
             campaign_id AS campaignId,
             ref_kind AS refKind,
             ref_id AS refId,
             display_name AS displayName,
             status,
             metadata_json AS metadataJson,
             created_at AS createdAt,
             updated_at AS updatedAt
           FROM campaign_narrative_refs
           WHERE campaign_id = ? AND ref_kind = ? AND ref_id = ?`
    });
    this.selectByCampaign = prepareRowQuery(db, {
      label: 'narrative ref',
      row: narrativeRefRowSchema,
      sql: `SELECT
             campaign_id AS campaignId,
             ref_kind AS refKind,
             ref_id AS refId,
             display_name AS displayName,
             status,
             metadata_json AS metadataJson,
             created_at AS createdAt,
             updated_at AS updatedAt
           FROM campaign_narrative_refs
           WHERE campaign_id = ?
           ORDER BY ref_kind, ref_id`
    });
  }

  upsert(input: UpsertNarrativeRefInput): void {
    this.db
      .prepare(
        `INSERT INTO campaign_narrative_refs (
           campaign_id,
           ref_kind,
           ref_id,
           display_name,
           status,
           metadata_json
         ) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(campaign_id, ref_kind, ref_id) DO UPDATE SET
           display_name = excluded.display_name,
           status = excluded.status,
           metadata_json = excluded.metadata_json,
           updated_at = CURRENT_TIMESTAMP`
      )
      .run(
        input.campaignId,
        input.refKind,
        input.refId,
        input.displayName,
        input.status,
        input.metadataJson
      );
  }

  get(campaignId: string, refKind: 'npc' | 'location', refId: string): NarrativeRefRow | null {
    return this.selectOne.get(campaignId, refKind, refId) ?? null;
  }

  listByCampaign(campaignId: string): NarrativeRefRow[] {
    return this.selectByCampaign.all(campaignId);
  }

  updateStatus(input: UpdateNarrativeRefStatusInput): void {
    this.db
      .prepare(
        `UPDATE campaign_narrative_refs
         SET status = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE campaign_id = ? AND ref_kind = ? AND ref_id = ?`
      )
      .run(input.status, input.campaignId, input.refKind, input.refId);
  }
}

/** Migration wrapper for SW-65: composition and tests still call it. Removed with the other `createX` wrappers. */
export function createNarrativeRefRepository(db: GameDb): NarrativeRefRepository {
  return new SqliteNarrativeRefRepository(db);
}
