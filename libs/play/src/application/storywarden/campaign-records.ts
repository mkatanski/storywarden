import type { TransactionRunner } from '@storywarden/core/database';
import type {
  CampaignPolicyFiles,
  CampaignRepository,
  PlayMode,
  SessionRepository
} from '@storywarden/campaigns';
import type { CampaignSummary } from '../api/views.types';
import { toCampaignInfo } from '../campaign-info';
import type { CampaignRecord } from './storywarden.types';

type CampaignRepos = { campaigns: CampaignRepository; sessions: SessionRepository };

/** Every campaign with its most recent session (an open one first), or null when it has none. */
export function listCampaignSummaries({ campaigns, sessions }: CampaignRepos): CampaignSummary[] {
  return campaigns.list().map((campaign) => {
    const latestSession = sessions.listByCampaign(campaign.id).at(0);

    return {
      ...toCampaignInfo(campaign),
      latestSession: latestSession
        ? { title: latestSession.title, status: latestSession.status }
        : null
    };
  });
}

/** What creating a campaign writes to: the campaign rows, in one transaction, and the policy files. */
export type CampaignCreationDeps = {
  transaction: TransactionRunner;
  campaigns: CampaignRepository;
  policyFiles: CampaignPolicyFiles;
};

/**
 * Creates the campaign row pinned to the system and writes its first policy file, in one
 * transaction: when the file cannot be written, the row is rolled back, so a retry creates the
 * campaign once.
 */
export function createCampaignWithPolicy(
  { transaction, campaigns, policyFiles }: CampaignCreationDeps,
  input: { name: string; playMode: PlayMode; systemModuleId: string; systemModuleVersion: string }
): CampaignRecord {
  return transaction.run(() => {
    const campaignId = campaigns.create({ ...input, activePolicyVersion: 1 });
    const campaign = campaigns.get(campaignId);

    if (!campaign) {
      throw new Error(`Missing campaign after creation: ${campaignId}`);
    }

    policyFiles.ensureDefault(campaignId, {
      locale: campaign.locale,
      version: campaign.activePolicyVersion
    });

    return campaign;
  });
}
