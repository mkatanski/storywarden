import { Command } from '@nestjs/cqrs';
import type { CampaignRecord } from '@storywarden/campaigns';
import type { CreateCampaignInput } from '../api/handles.types';
import type { EmptyCampaignName, SystemNotInstalled, UseCaseResult } from '../api/results.types';

/**
 * Set up a campaign to play: pinned to an installed system module, under a name that is not blank,
 * with its first policy file. The TUI's facade and the MCP host tools create campaigns through it.
 */
export class SetUpCampaignCommand extends Command<
  UseCaseResult<CampaignRecord, SystemNotInstalled | EmptyCampaignName>
> {
  constructor(readonly input: CreateCampaignInput) {
    super();
  }
}
