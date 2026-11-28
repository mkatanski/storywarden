import type { CharactersSessionContext } from '@storywarden/characters';
import type { EventMetadata } from '@storywarden/audit';
import { ToolsModule } from '../tool-server/tools.module';
import type { CampaignScope } from './campaign.scope';

export type SessionScopeInput = {
  sessionId: string;
  /** Read on every append, so events carry the turn metadata current at that moment. */
  getEventMetadata: () => Required<EventMetadata> | undefined;
  turnContextAvailable: boolean;
};

/**
 * The session scope: the campaign scope it was built on, the session's context as the services
 * take it, and the session's tools.
 */
export class SessionScope {
  readonly campaignScope: CampaignScope;
  readonly sessionId: string;
  readonly tools: ToolsModule;
  private readonly getEventMetadata: SessionScopeInput['getEventMetadata'];

  /**
   * Builds the tools module on a campaign scope. Its registry is the same for every caller, in the
   * live session and in the MCP server process alike.
   */
  constructor(campaignScope: CampaignScope, input: SessionScopeInput) {
    const { appScope } = campaignScope;
    const { characters } = appScope;
    const { sessionId, getEventMetadata } = input;

    this.campaignScope = campaignScope;
    this.sessionId = sessionId;
    this.getEventMetadata = getEventMetadata;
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
      combatService: appScope.combatService,
      checksService: appScope.checksService
    });
  }

  /**
   * The session as the services take it. Its `turn` is read at each access, as `getEventMetadata`
   * was: a tool that ignores the turn never reads the turn context file, and an event carries the
   * turn in progress when it is appended.
   */
  sessionContext(): CharactersSessionContext {
    const { getEventMetadata } = this;

    return {
      ...this.campaignScope.campaignContext,
      sessionId: this.sessionId,
      get turn() {
        return getEventMetadata();
      }
    };
  }
}
