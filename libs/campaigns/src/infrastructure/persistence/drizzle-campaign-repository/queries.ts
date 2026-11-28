import { desc, eq } from 'drizzle-orm';
import { campaigns, selectRow, selectRows, type DrizzleDb } from '@storywarden/core/database';
import { campaignRecordSchema, type CampaignRecord } from '../../../domain/campaign.types';

const campaignRow = { label: 'campaign', row: campaignRecordSchema };

const CAMPAIGN_COLUMNS = {
  id: campaigns.id,
  name: campaigns.name,
  playMode: campaigns.playMode,
  systemModuleId: campaigns.systemModuleId,
  systemModuleVersion: campaigns.systemModuleVersion,
  locale: campaigns.locale,
  activePolicyVersion: campaigns.activePolicyVersion
};

/** Campaign reads. */
export class CampaignQueries {
  constructor(private readonly db: DrizzleDb) {}

  get(id: string): CampaignRecord | null {
    return (
      selectRow(
        this.db.select(CAMPAIGN_COLUMNS).from(campaigns).where(eq(campaigns.id, id)),
        campaignRow
      ) ?? null
    );
  }

  list(): CampaignRecord[] {
    return selectRows(
      this.db
        .select(CAMPAIGN_COLUMNS)
        .from(campaigns)
        .orderBy(desc(campaigns.createdAt), desc(campaigns.id)),
      campaignRow
    );
  }
}
