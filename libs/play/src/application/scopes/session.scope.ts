import type { CharactersSessionContext } from '@storywarden/characters';
import type { EventMetadata } from '@storywarden/audit';
import { CadenceSessionModule } from '@storywarden/combat';
import { ToolsModule } from '../tool-server/tools.module';
import type { CampaignScope } from './campaign.scope';

export type SessionScopeInput = {
  sessionId: string;
  /** Read on every append, so events carry the turn metadata current at that moment. */
  getEventMetadata: () => Required<EventMetadata> | undefined;
  turnContextAvailable: boolean;
};

/**
 * The session scope: the campaign scope it was built on, the session-scope module of each library
 * that is not a Nest module yet, and the session's tools.
 */
export class SessionScope {
  readonly campaignScope: CampaignScope;
  readonly sessionId: string;
  readonly cadence: CadenceSessionModule;
  readonly tools: ToolsModule;
  private readonly getEventMetadata: SessionScopeInput['getEventMetadata'];

  /**
   * Builds the session-scope modules on a campaign scope, each after the modules it receives, and
   * last the tools module over all three scopes. Its registry is the same for every caller, in the
   * live session and in the MCP server process alike.
   */
  constructor(campaignScope: CampaignScope, input: SessionScopeInput) {
    const { appScope, campaignContext, system } = campaignScope;
    const { characters } = appScope;
    const { sessionId, getEventMetadata } = input;

    this.campaignScope = campaignScope;
    this.sessionId = sessionId;
    this.getEventMetadata = getEventMetadata;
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
    this.tools = new ToolsModule({
      scope: {
        sessionId,
        rulesPackId: campaignScope.rulesPack.id,
        turnContextAvailable: input.turnContextAvailable,
        transaction: appScope.transaction,
        session: () => this.sessionContext()
      },
      eventLog: appScope.eventLog,
      rules: appScope.rules,
      characters,
      campaign: appScope.campaign,
      narrative: appScope.narrative,
      resolutionCampaign: campaignScope.resolution,
      cadenceSession: this.cadence
    });
  }

  /** The session as the services take it, with the turn in progress right now. */
  sessionContext(): CharactersSessionContext {
    return {
      ...this.campaignScope.campaignContext,
      sessionId: this.sessionId,
      turn: this.getEventMetadata()
    };
  }
}
