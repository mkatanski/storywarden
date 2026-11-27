import { ActorsSessionModule } from '#domains/actors/index.js';
import type { EventMetadata } from '#domains/audit/index.js';
import { CadenceSessionModule } from '#domains/cadence/index.js';
import { CampaignSessionModule } from '#domains/campaign/index.js';
import { NarrativeSessionModule } from '#domains/narrative/index.js';
import { ToolsModule } from '#tools/tools-module.js';
import type { CampaignScope } from './campaign-scope.js';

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
      appScope.audit
    );
    this.narrative = new NarrativeSessionModule(
      { sessionId, transaction: appScope.transaction },
      appScope.narrative,
      appScope.audit
    );
    this.cadence = new CadenceSessionModule({
      scope: { sessionId, getEventMetadata, transaction: appScope.transaction, system },
      cadence: appScope.cadence,
      audit: appScope.audit,
      actors: campaignScope.actors
    });
    this.campaign = new CampaignSessionModule(
      { sessionId, campaignId: campaign.id, dataDir: appScope.dataDir },
      appScope.campaign,
      appScope.audit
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
      audit: appScope.audit,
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
