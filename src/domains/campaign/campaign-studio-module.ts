import type { CampaignModule } from './campaign-module.js';
import { StudioService, type StudioServiceDeps } from './drafts/studio-service.js';

/** The campaign the studio drafts for, its draft generator, and whether drafts go to canon. */
export type CampaignStudioScope = {
  campaignId: string;
  /** Writes a campaign draft for a theme; the use cases pass their draft agent. */
  generateDraft: StudioServiceDeps['generateDraft'];
  /** Whether a written draft is promoted to the campaign's canon as a `campaign_draft`. */
  autoPromote: boolean;
};

/**
 * The campaign domain's studio, at campaign scope. Drafting a campaign does not need the pinned
 * system module, so it is built apart from the campaign runtime, on the process's app scope.
 */
export class CampaignStudioModule {
  readonly studioService: StudioService;

  constructor(scope: CampaignStudioScope, campaign: CampaignModule) {
    this.studioService = new StudioService({
      generateDraft: scope.generateDraft,
      promoteDraft: scope.autoPromote
        ? ({ draft, markdown }) =>
            campaign.canon.promote({
              campaignId: scope.campaignId,
              kind: 'campaign_draft',
              title: draft.title,
              body: markdown
            })
        : undefined
    });
  }
}
