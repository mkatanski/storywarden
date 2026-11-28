import type { EventLogRepository } from '@storywarden/audit';
import { buildCampaignDir } from './infrastructure/campaign-files';
import type { CampaignModule } from './campaigns.module';
import { PolicyService } from './application/policy.service';

/** The session the campaign session module is built for, its campaign, and the data directory. */
export type CampaignSessionScope = {
  sessionId: string;
  campaignId: string;
  /** The data directory; the campaign's policy files live in its campaign folder. */
  dataDir: string;
};

/**
 * The campaign domain at session scope: the campaign's policy, whose changes are recorded in the
 * session's owner audit.
 */
export class CampaignSessionModule {
  readonly policyService: PolicyService;

  constructor(scope: CampaignSessionScope, campaign: CampaignModule, eventLog: EventLogRepository) {
    this.policyService = new PolicyService({
      campaignDir: buildCampaignDir(scope.dataDir, scope.campaignId),
      campaignId: scope.campaignId,
      sessionId: scope.sessionId,
      campaigns: campaign.campaigns,
      policyVersions: campaign.policyVersions,
      eventLog
    });
  }
}
