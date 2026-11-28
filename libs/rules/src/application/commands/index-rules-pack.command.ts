import { Command } from '@nestjs/cqrs';
import type { CampaignContext } from '@storywarden/shared/domain';

/**
 * Index the rules pack of the module the campaign is pinned to: its rules sections, compendium
 * records and play bundle recipes replace whatever was indexed for that pack.
 */
export class IndexRulesPackCommand extends Command<void> {
  constructor(readonly campaign: CampaignContext) {
    super();
  }
}
