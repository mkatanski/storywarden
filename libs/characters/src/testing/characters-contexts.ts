import type {
  CampaignContext,
  SessionContext,
  SystemModulePin,
  TurnMetadata
} from '@storywarden/shared/domain';

/** The campaign of a spec, pinned to `example-fantasy@0.2.0` unless it says otherwise. */
export function charactersCampaign(
  campaignId: string,
  options: { system?: SystemModulePin } = {}
): CampaignContext {
  return {
    campaignId,
    system: options.system ?? { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' }
  };
}

/** A session of a spec's campaign, with the turn in progress when it has one. */
export function charactersSession(
  campaign: CampaignContext,
  sessionId: string,
  turn?: TurnMetadata
): SessionContext {
  return { ...campaign, sessionId, ...(turn ? { turn } : {}) };
}
