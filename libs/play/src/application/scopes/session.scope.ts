import { ActorsSessionModule } from '@storywarden/characters';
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
 * The session scope: the campaign scope it was built on, the session-scope module of each domain,
 * and the session's tools.
 */
export class SessionScope {
  readonly campaignScope: CampaignScope;
  readonly sessionId: string;
  readonly actors: ActorsSessionModule;
  readonly narrative: NarrativeSessionModule;
  readonly cadence: CadenceSessionModule;
  readonly campaign: CampaignSessionModule;
  readonly tools: ToolsModule;

  /**
   * Builds the session-scope modules on a campaign scope, each after the modules it receives, and
   * last the tools module over all three scopes. Its registry is the same for every caller, in the
   * live session and in the MCP server process alike.
   */
  constructor(campaignScope: CampaignScope, input: SessionScopeInput) {
    const { appScope, campaign, system } = campaignScope;
    const { sessionId, getEventMetadata } = input;

    this.campaignScope = campaignScope;
    this.sessionId = sessionId;
    this.actors = new ActorsSessionModule(
      { sessionId, getEventMetadata },
      appScope.actors,
      appScope.eventLog
    );
    this.narrative = new NarrativeSessionModule({
      scope: { sessionId, transaction: appScope.transaction },
      narrative: appScope.narrative,
      eventLog: appScope.eventLog,
      explanations: appScope.explanations
    });
    this.cadence = new CadenceSessionModule({
      scope: { sessionId, getEventMetadata, transaction: appScope.transaction, system },
      cadence: appScope.cadence,
      eventLog: appScope.eventLog,
      actors: campaignScope.actors
    });
    this.campaign = new CampaignSessionModule(
      { sessionId, campaignId: campaign.id, dataDir: appScope.dataDir },
      appScope.campaign,
      appScope.eventLog
    );
    this.tools = new ToolsModule({
      scope: {
        campaignId: campaign.id,
        sessionId,
        rulesPackId: campaignScope.rulesPack.id,
        turnContextAvailable: input.turnContextAvailable,
        transaction: appScope.transaction,
        getEventMetadata,
        saveCheckpoint: input.saveCheckpoint
      },
      eventLog: appScope.eventLog,
      rules: appScope.rules,
      actors: appScope.actors,
      campaign: appScope.campaign,
      narrative: appScope.narrative,
      actorsCampaign: campaignScope.actors,
      narrativeCampaign: campaignScope.narrative,
      resolutionCampaign: campaignScope.resolution,
      actorsSession: this.actors,
      narrativeSession: this.narrative,
      cadenceSession: this.cadence
    });
  }
}
