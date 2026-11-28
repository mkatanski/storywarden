import { Command } from '@nestjs/cqrs';
import type { SystemModulePin } from '@storywarden/shared/domain';
import type { CampaignRecord } from '../../domain/campaign.types';
import type { PlayMode } from '../../domain/play-mode.types';

/** What a new campaign is created with. */
export type CreateCampaignInput = { name: string; playMode: PlayMode; pin: SystemModulePin };

/** Create a campaign under a new id, pinned to `input.pin`, with its first policy file. */
export class CreateCampaignCommand extends Command<CampaignRecord> {
  constructor(readonly input: CreateCampaignInput) {
    super();
  }
}
