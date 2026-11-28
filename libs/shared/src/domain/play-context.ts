/** The exact system module a campaign is pinned to. */
export interface SystemModulePin {
  readonly systemModuleId: string;
  readonly systemModuleVersion: string;
}

/** A campaign and its pin: enough to read the campaign's state and its system definitions. */
export interface CampaignContext {
  readonly campaignId: string;
  readonly system: SystemModulePin;
}

/** The turn an event belongs to. */
export interface TurnMetadata {
  readonly turnId: string;
  readonly policyVersionId: number;
}

/** A session of a campaign, and the turn in progress when there is one. */
export interface SessionContext extends CampaignContext {
  readonly sessionId: string;
  readonly turn?: TurnMetadata;
}
