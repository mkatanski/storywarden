import { Injectable } from '@nestjs/common';
import { CampaignRepository, SessionRepository } from '@storywarden/campaigns';
import {
  assertAdvancementDerivedStateLookupConfigured,
  CharacterRulesLookups
} from '@storywarden/characters';
import type { SessionToolRegistry } from '@storywarden/core/mcp';
import { GameSystemRegistry } from '@storywarden/game-systems';
import {
  campaignContextOf,
  sessionContextOf,
  SessionStartup,
  ToolRegistries,
  TurnContextFiles
} from '@storywarden/play';
import { McpServerArgs } from './mcp-server-args';

/**
 * The tools of the one session the process serves, over the application context's database: each
 * call attributes its events to the turn the turn context file names at that moment.
 */
@Injectable()
export class SessionTools {
  constructor(
    private readonly args: McpServerArgs,
    private readonly campaigns: CampaignRepository,
    private readonly sessions: SessionRepository,
    private readonly systems: GameSystemRegistry,
    private readonly rulesLookups: CharacterRulesLookups,
    private readonly startup: SessionStartup,
    private readonly toolRegistries: ToolRegistries,
    private readonly turnContextFiles: TurnContextFiles
  ) {}

  /**
   * Checks that the campaign and the session exist and fit the requested pin, runs the startup
   * step and returns the session's tool registry. `record_narrative_influence` is listed only
   * with a turn context file.
   */
  async open(): Promise<SessionToolRegistry> {
    const { args } = this;
    const campaign = this.campaigns.get(args.campaignId);

    if (!campaign) {
      throw new Error(`Missing campaign: ${args.campaignId}`);
    }

    if (
      campaign.systemModuleId !== args.systemId ||
      campaign.systemModuleVersion !== args.systemVersion
    ) {
      throw new Error(
        `Campaign ${args.campaignId} is pinned to ${campaign.systemModuleId}@${campaign.systemModuleVersion}, but registry requested ${args.systemId}@${args.systemVersion}`
      );
    }

    const session = this.sessions.get(args.sessionId);

    if (!session) {
      throw new Error(`Missing session: ${args.sessionId}`);
    }

    if (session.campaignId !== args.campaignId) {
      throw new Error(
        `Session ${args.sessionId} belongs to campaign ${session.campaignId}, but registry requested campaign ${args.campaignId}`
      );
    }

    const pin = { systemModuleId: args.systemId, systemModuleVersion: args.systemVersion };
    assertAdvancementDerivedStateLookupConfigured({
      system: this.systems.get(pin),
      advancementDerivedStateLookup: this.rulesLookups.advancementDerivedStateLookup(pin),
      consumer: 'the MCP server'
    });

    const sessionContext = sessionContextOf(campaignContextOf(campaign), args.sessionId, () =>
      this.turnContextFiles.read(args.turnContextFile)
    );

    await this.startup.run(sessionContext);

    return this.toolRegistries
      .create({ turnContextAvailable: args.turnContextFile !== undefined })
      .forSession(sessionContext);
  }
}
