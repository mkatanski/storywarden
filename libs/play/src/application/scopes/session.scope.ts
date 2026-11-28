import type { CharactersSessionContext } from '@storywarden/characters';
import type { EventMetadata } from '@storywarden/audit';
import { CadenceSessionModule } from '@storywarden/combat';
import { CampaignSessionModule } from '@storywarden/campaigns';
import { NarrativeSessionModule } from '@storywarden/narrative';
import { ToolsModule } from '../tool-server/tools.module';
import type { CampaignScope } from './campaign.scope';

export type SessionScopeInput = {
  sessionId: string;
  /** Read on every append, so events carry the turn metadata current at that moment. */
  getEventMetadata: () => Required<EventMetadata> | undefined;
  turnContextAvailable: boolean;
  /** Saves a checkpoint of the session; the use case the `save_checkpoint` tool runs. */
  saveCheckpoint: (label: string) => Promise<string>;
};

/**
 * The session scope: the campaign scope it was built on, the session-scope module of each library
 * that is not a Nest module yet, and the session's tools.
 */
export class SessionScope {
  readonly campaignScope: CampaignScope;
  readonly sessionId: string;
  readonly narrative: NarrativeSessionModule;
  readonly cadence: CadenceSessionModule;
  readonly campaign: CampaignSessionModule;
  readonly tools: ToolsModule;
  private readonly getEventMetadata: SessionScopeInput['getEventMetadata'];

  /**
   * Builds the session-scope modules on a campaign scope, each after the modules it receives, and
   * last the tools module over all three scopes. Its registry is the same for every caller, in the
   * live session and in the MCP server process alike.
   */
  constructor(campaignScope: CampaignScope, input: SessionScopeInput) {
    const { appScope, campaign, campaignContext, system } = campaignScope;
    const { characters } = appScope;
    const { sessionId, getEventMetadata } = input;

    this.campaignScope = campaignScope;
    this.sessionId = sessionId;
    this.getEventMetadata = getEventMetadata;
    this.narrative = new NarrativeSessionModule({
      scope: { sessionId, transaction: appScope.transaction },
      narrative: appScope.narrative,
      eventLog: appScope.eventLog,
      explanations: appScope.explanations
    });
    this.cadence = new CadenceSessionModule({
      scope: {
        sessionId,
        getEventMetadata,
        transaction: appScope.transaction,
        campaign: campaignContext,
        system
      },
      cadence: appScope.cadence,
      eventLog: appScope.eventLog,
      characterScope: characters.characterScope,
      characterEffectExpiry: characters.characterEffectExpiry,
      recoveryService: characters.recoveryService
    });
    this.campaign = new CampaignSessionModule(
      { sessionId, campaignId: campaign.id, dataDir: appScope.dataDir },
      appScope.campaign,
      appScope.eventLog
    );
    this.tools = new ToolsModule({
      scope: {
        sessionId,
        rulesPackId: campaignScope.rulesPack.id,
        turnContextAvailable: input.turnContextAvailable,
        transaction: appScope.transaction,
        getEventMetadata,
        session: () => this.sessionContext(),
        saveCheckpoint: input.saveCheckpoint
      },
      eventLog: appScope.eventLog,
      rules: appScope.rules,
      characters,
      campaign: appScope.campaign,
      narrative: appScope.narrative,
      narrativeCampaign: campaignScope.narrative,
      resolutionCampaign: campaignScope.resolution,
      narrativeSession: this.narrative,
      cadenceSession: this.cadence
    });
  }

  /** The session as the character services take it, with the turn in progress right now. */
  sessionContext(): CharactersSessionContext {
    return {
      ...this.campaignScope.campaignContext,
      sessionId: this.sessionId,
      turn: this.getEventMetadata()
    };
  }
}
