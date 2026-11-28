import { Command } from '@nestjs/cqrs';
import type { NewCampaign } from '../../domain/campaign';
import type { CampaignRecord } from '../../domain/campaign.types';

/**
 * Make sure the campaign `input.id` exists: create it with `input` when it does not, and keep it
 * as it is, pin included, when it does.
 */
export class EnsureCampaignCommand extends Command<CampaignRecord> {
  constructor(readonly input: NewCampaign) {
    super();
  }
}
