import type { CampaignContext, SessionContext, TurnMetadata } from '@storywarden/shared/domain';

/** The campaign row fields a campaign context is built from. */
type PinnedCampaign = {
  readonly id: string;
  readonly systemModuleId: string;
  readonly systemModuleVersion: string;
};

/** The campaign and its pin, as the services take them. */
export function campaignContextOf(campaign: PinnedCampaign): CampaignContext {
  return {
    campaignId: campaign.id,
    system: {
      systemModuleId: campaign.systemModuleId,
      systemModuleVersion: campaign.systemModuleVersion
    }
  };
}

/**
 * A session of `campaign` as the services and tools take it. Its `turn` is read at each access:
 * a call that ignores the turn never reads it, so a tool that ignores the turn never reads the
 * turn context file, and an event carries the turn in progress when it is appended.
 */
export function sessionContextOf(
  campaign: CampaignContext,
  sessionId: string,
  readTurn: () => TurnMetadata | undefined
): SessionContext {
  return {
    campaignId: campaign.campaignId,
    system: campaign.system,
    sessionId,
    get turn() {
      return readTurn();
    }
  };
}
