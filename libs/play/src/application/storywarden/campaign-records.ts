import {
  buildCampaignDir,
  ensureCampaignPolicyFile,
  type CampaignRepository,
  type PlayMode,
  type SessionRepository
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

/** Creates the campaign row pinned to the system, then writes its first policy file. */
export function createCampaignWithPolicy(
  deps: { dataDir: string; campaigns: CampaignRepository },
  input: { name: string; playMode: PlayMode; systemModuleId: string; systemModuleVersion: string }
): CampaignRecord {
  const { dataDir, campaigns } = deps;
  const campaignId = campaigns.create({ ...input, activePolicyVersion: 1 });
  const campaign = campaigns.get(campaignId);

  if (!campaign) {
    throw new Error(`Missing campaign after creation: ${campaignId}`);
  }

  ensureCampaignPolicyFile({
    campaignDir: buildCampaignDir(dataDir, campaignId),
    locale: campaign.locale,
    version: campaign.activePolicyVersion
  });

  return campaign;
}
