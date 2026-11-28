import type { SystemModulePin } from '@storywarden/shared/domain';

/** A campaign was created, pinned to one exact system module version for good. */
export class CampaignCreatedEvent {
  constructor(
    readonly campaignId: string,
    readonly pin: SystemModulePin
  ) {}
}
