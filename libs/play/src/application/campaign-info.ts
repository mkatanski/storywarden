import type { CampaignInfo } from './api/views.types';

/** The campaign fields the use-case API exposes, from any row that carries them. */
export function toCampaignInfo(campaign: CampaignInfo): CampaignInfo {
  return {
    id: campaign.id,
    name: campaign.name,
    systemModuleId: campaign.systemModuleId,
    systemModuleVersion: campaign.systemModuleVersion,
    playMode: campaign.playMode
  };
}
