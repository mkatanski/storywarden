import {
  buildCampaignDir,
  ensureCampaignPolicyFile,
  type PlayMode
} from '#domains/campaign/index.js';
import type { Storage } from '#composition/index.js';
import type { CampaignInfo, CampaignSummary } from '../api/views.js';
import type { CampaignRecord } from './types.js';

type CampaignRepos = Pick<Storage['repos'], 'campaigns' | 'sessions'>;

export function toCampaignInfo(campaign: CampaignRecord): CampaignInfo {
  return {
    id: campaign.id,
    name: campaign.name,
    systemModuleId: campaign.systemModuleId,
    systemModuleVersion: campaign.systemModuleVersion,
    playMode: campaign.playMode
  };
}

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
  deps: { dataDir: string; campaigns: Storage['repos']['campaigns'] },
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
