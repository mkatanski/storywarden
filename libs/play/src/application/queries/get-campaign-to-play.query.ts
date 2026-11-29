import { Query } from '@nestjs/cqrs';
import type { CampaignRecord } from '@storywarden/campaigns';
import type { CampaignNotFound, UseCaseResult } from '../api/results.types';

/**
 * The campaign to resume or choose, once its pinned system module loads. The TUI's facade and the
 * MCP host tools pick a campaign to play through it.
 */
export class GetCampaignToPlayQuery extends Query<UseCaseResult<CampaignRecord, CampaignNotFound>> {
  constructor(readonly campaignId: string) {
    super();
  }
}
