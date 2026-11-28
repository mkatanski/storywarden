import { Injectable } from '@nestjs/common';
import { CampaignRepository, SessionRepository } from '@storywarden/campaigns';
import {
  assertAdvancementDerivedStateLookupConfigured,
  CharacterRulesLookups
} from '@storywarden/characters';
import type { SessionToolRegistry } from '@storywarden/core/mcp';
import { GameSystemRegistry } from '@storywarden/game-systems';
import { SessionStartup } from '../live-session/session-startup';
import { campaignContextOf, sessionContextOf } from '../play-contexts';
import { TurnContextFiles } from '../ports/turn-context-files.port';
import { ToolRegistries } from './tool-registries';

export type PersistentToolRegistryOptions = {
  campaignId: string;
  dataFile: string;
  /** The folder the pinned module `systemId@systemVersion` is loaded from. */
  systemsRoot: string;
  systemId: string;
  systemVersion: string;
  sessionId: string;
  turnContextFile?: string;
  /**
   * Replaces the character rules lookups that the pinned module's advancement provider serves;
   * specs pass their own. A module that compiles advancement needs an advancement lookup: without
   * one the registry is refused.
   */
  characterRulesLookups?: CharacterRulesLookups;
};

/** The tools of one session, served from an application context of their own. */
export type SessionTools = {
  readonly registry: SessionToolRegistry;
  /** Closes the application context, and with it the database connection; twice is safe. */
  close(): Promise<void>;
};

/**
 * Serves the tools of one session over the application context's database, as the MCP server
 * process does: each call attributes its events to the turn the turn context file names at that
 * moment.
 */
@Injectable()
export class PersistentToolRegistries {
  constructor(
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
  open(options: PersistentToolRegistryOptions): SessionToolRegistry {
    const campaign = this.campaigns.get(options.campaignId);

    if (!campaign) {
      throw new Error(`Missing campaign: ${options.campaignId}`);
    }

    if (
      campaign.systemModuleId !== options.systemId ||
      campaign.systemModuleVersion !== options.systemVersion
    ) {
      throw new Error(
        `Campaign ${options.campaignId} is pinned to ${campaign.systemModuleId}@${campaign.systemModuleVersion}, but registry requested ${options.systemId}@${options.systemVersion}`
      );
    }

    const session = this.sessions.get(options.sessionId);

    if (!session) {
      throw new Error(`Missing session: ${options.sessionId}`);
    }

    if (session.campaignId !== options.campaignId) {
      throw new Error(
        `Session ${options.sessionId} belongs to campaign ${session.campaignId}, but registry requested campaign ${options.campaignId}`
      );
    }

    const pin = { systemModuleId: options.systemId, systemModuleVersion: options.systemVersion };
    assertAdvancementDerivedStateLookupConfigured({
      system: this.systems.get(pin),
      advancementDerivedStateLookup: this.rulesLookups.advancementDerivedStateLookup(pin),
      consumer: 'createPersistentToolRegistry'
    });

    const sessionContext = sessionContextOf(campaignContextOf(campaign), options.sessionId, () =>
      this.turnContextFiles.read(options.turnContextFile)
    );

    this.startup.run(sessionContext);

    return this.toolRegistries
      .create({ turnContextAvailable: options.turnContextFile !== undefined })
      .forSession(sessionContext);
  }
}
