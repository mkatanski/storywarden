import { Injectable } from '@nestjs/common';
import {
  GameDatabase,
  prepareRowQuery,
  type GameDb,
  type RowQuery
} from '@storywarden/core/database';
import { narrativeRefRowSchema, type NarrativeRefRow } from '../../domain/narrative-ref.types';
import {
  NarrativeRefRepository,
  type UpdateNarrativeRefStatusInput,
  type UpsertNarrativeRefInput
} from '../../application/ports/narrative-ref.repository';

/** The narrative refs in the `campaign_narrative_refs` table, on the connection `DatabaseModule` provides. */
@Injectable()
export class SqliteNarrativeRefRepository extends NarrativeRefRepository {
  private readonly db: GameDb;
  private readonly selectOne: RowQuery<NarrativeRefRow>;
  private readonly selectByCampaign: RowQuery<NarrativeRefRow>;

  constructor(database: GameDatabase) {
    super();
    this.db = database.connection;
    this.selectOne = prepareRowQuery(this.db, {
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
    this.selectByCampaign = prepareRowQuery(this.db, {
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

  override upsert(input: UpsertNarrativeRefInput): void {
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

  override get(
    campaignId: string,
    refKind: 'npc' | 'location',
    refId: string
  ): NarrativeRefRow | null {
    return this.selectOne.get(campaignId, refKind, refId) ?? null;
  }

  override listByCampaign(campaignId: string): NarrativeRefRow[] {
    return this.selectByCampaign.all(campaignId);
  }

  override updateStatus(input: UpdateNarrativeRefStatusInput): void {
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
