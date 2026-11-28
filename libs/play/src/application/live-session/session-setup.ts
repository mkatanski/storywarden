import path from 'node:path';
import { Injectable, Optional } from '@nestjs/common';
import {
  assertAdvancementDerivedStateLookupConfigured,
  CharacterRulesLookups,
  type SuggestCharacterCreation
} from '@storywarden/characters';
import { loadConfig, type EnvInput } from '@storywarden/core/config';
import { DatabaseOptions } from '@storywarden/core/database';
import {
  CampaignPolicyFiles,
  CampaignRepository,
  SessionRepository,
  type CampaignRecord,
  type PlayMode,
  DEFAULT_SCENE_STATE,
  buildCampaignDir
} from '@storywarden/campaigns';
import { assertSafePathSegment } from '@storywarden/core/filesystem';
import { AgentRuntime, type AgentToolAccess } from '@storywarden/core/ai';
import { GameSystemRegistry, GameSystemsOptions } from '@storywarden/game-systems';
import { NarrativeInfluenceService } from '@storywarden/narrative';
import { rulesPackIdOf } from '@storywarden/rules';
import type { CampaignContext, SessionContext } from '@storywarden/shared/domain';
import type { AppPaths } from '../api/app-paths.types';
import { campaignContextOf, sessionContextOf } from '../play-contexts';
import { PromptBundles } from '../ports/prompt-bundles.port';
import { buildMcpServerLaunch } from '../tool-server/launch';
import { McpServerEntry } from '../tool-server/mcp-server-entry';
import { ToolRegistries } from '../tool-server/tool-registries';
import { LocalStudios, type LocalStudio } from '../studio';
import {
  DEFAULT_CAMPAIGN_ID,
  DEFAULT_CAMPAIGN_LOCALE,
  DEFAULT_CAMPAIGN_NAME,
  DEFAULT_CAMPAIGN_POLICY_VERSION,
  DEFAULT_CAMPAIGN_SYSTEM_MODULE_ID,
  DEFAULT_CAMPAIGN_SYSTEM_MODULE_VERSION,
  DEFAULT_SESSION_TITLE
} from './defaults';
import { gmSessionPaths } from './gm/paths';
import { loadCampaignRuntimeResources } from './runtime-resources';
import { SessionStartup } from './session-startup';
import type { LiveSessionOptions, LiveSessionState } from './live-session.types';

function defaultSessionIdForCampaign(campaignId: string) {
  return `${campaignId}-session`;
}

/** The database file in a data directory; one process opens one connection to it. */
export function databaseFileIn(dataDir: string) {
  return path.join(dataDir, 'codex-dm.sqlite');
}

/**
 * What a live session in `dataDir` plays: the campaign and session ids, and the GM's paths. Checks
 * both ids as path segments; opens and writes nothing.
 */
export function liveSessionTargetIn(
  dataDir: string,
  options: Pick<LiveSessionOptions, 'campaignId' | 'sessionId'>
) {
  const campaignId = assertSafePathSegment(options.campaignId ?? DEFAULT_CAMPAIGN_ID, 'campaignId');
  const sessionId = options.sessionId ?? defaultSessionIdForCampaign(campaignId);
  const gmPaths = gmSessionPaths(dataDir, campaignId, sessionId);

  return { dataDir, campaignId, sessionId, gmPaths };
}

/**
 * What a live session plays and where: the data directory (the option's, or the configured one),
 * the campaign and session ids, and the GM's paths. Checks both ids as path segments; opens and
 * writes nothing, so a caller that creates an application context for the session runs it first.
 */
export function resolveLiveSessionTarget(env: EnvInput, options: LiveSessionOptions) {
  return liveSessionTargetIn(path.resolve(options.dataDir ?? loadConfig(env).dataDir), options);
}

export type LiveSessionTarget = ReturnType<typeof liveSessionTargetIn>;

/**
 * Ensures the campaign row exists (pinned to the default module on first use), and writes the
 * default policy file only for a campaign this call created.
 */
function ensureLiveCampaign(
  { campaigns, policyFiles }: { campaigns: CampaignRepository; policyFiles: CampaignPolicyFiles },
  input: {
    campaignId: string;
    campaignName: string;
    playMode: PlayMode;
    dataDir: string;
    isNewCampaign: boolean;
  }
) {
  const { campaignId, dataDir } = input;

  campaigns.ensure({
    id: campaignId,
    name: input.campaignName,
    playMode: input.playMode,
    systemModuleId: DEFAULT_CAMPAIGN_SYSTEM_MODULE_ID,
    systemModuleVersion: DEFAULT_CAMPAIGN_SYSTEM_MODULE_VERSION,
    locale: DEFAULT_CAMPAIGN_LOCALE,
    activePolicyVersion: DEFAULT_CAMPAIGN_POLICY_VERSION
  });

  const persistedCampaign = campaigns.get(campaignId);
  const campaignDir = buildCampaignDir(dataDir, campaignId);

  if (!persistedCampaign) {
    throw new Error(`Missing campaign after initialization: ${campaignId}`);
  }
  const activeCampaign = persistedCampaign;
  if (input.isNewCampaign) {
    policyFiles.ensureDefault(campaignId, {
      locale: activeCampaign.locale,
      version: activeCampaign.activePolicyVersion
    });
  }

  return { activeCampaign, campaignDir };
}

/** Ensures the session row exists, belongs to the campaign, and has a scene state. */
function ensureLiveSessionRecord(
  sessions: SessionRepository,
  input: { sessionId: string; campaignId: string; title: string }
) {
  const { sessionId, campaignId } = input;

  sessions.ensure({
    id: sessionId,
    campaignId,
    title: input.title
  });

  const persistedSession = sessions.get(sessionId);

  if (!persistedSession) {
    throw new Error(`Missing session after initialization: ${sessionId}`);
  }

  if (persistedSession.campaignId !== campaignId) {
    throw new Error(
      `Session ${sessionId} already belongs to campaign ${persistedSession.campaignId}`
    );
  }

  if (!sessions.getSceneState(sessionId)) {
    sessions.setSceneState(sessionId, DEFAULT_SCENE_STATE);
  }
}

/**
 * The live session options a setup reads. The data directory, the app's paths, the agent runtime
 * and the rules lookups are the application context's.
 */
export type LiveSessionSetupOptions = Omit<
  LiveSessionOptions,
  'dataDir' | keyof AppPaths | 'agentRuntime' | 'characterRulesLookups'
>;

/** Everything a live session needs before it can take input. */
export type LiveSessionSetup = {
  dataDir: string;
  dataFile: string;
  campaignId: string;
  campaignDir: string;
  activeCampaign: CampaignRecord;
  playMode: PlayMode;
  sessionId: string;
  studio: LocalStudio;
  /** The campaign and its pin, as the services take them. */
  campaign: CampaignContext;
  /** The session as the services and tools take it, with the turn of the GM turn in progress. */
  session: SessionContext;
  /** The rules pack of the pinned module, which scopes every rules lookup. */
  rulesPackId: string;
  generateCharacterSuggestion: SuggestCharacterCreation | undefined;
  state: LiveSessionState;
  agentRuntime: AgentRuntime;
  gmToolAccess: AgentToolAccess;
  gmPaths: LiveSessionTarget['gmPaths'];
};

/**
 * Sets up live sessions in the application context's data directory: ensures the campaign and
 * session, runs the startup step, and builds the GM's tool access, with the launch of the MCP
 * server process when the context has an MCP server entry.
 */
@Injectable()
export class LiveSessionSetups {
  constructor(
    private readonly database: DatabaseOptions,
    private readonly systemsOptions: GameSystemsOptions,
    private readonly campaigns: CampaignRepository,
    private readonly policyFiles: CampaignPolicyFiles,
    private readonly sessions: SessionRepository,
    private readonly systems: GameSystemRegistry,
    private readonly rulesLookups: CharacterRulesLookups,
    private readonly narrativeInfluenceService: NarrativeInfluenceService,
    private readonly startup: SessionStartup,
    private readonly toolRegistries: ToolRegistries,
    private readonly studios: LocalStudios,
    private readonly promptBundles: PromptBundles,
    private readonly agentRuntime: AgentRuntime,
    @Optional() private readonly mcpServerEntry?: McpServerEntry
  ) {}

  /** The context's data directory, the folder of its database file. */
  get dataDir(): string {
    return path.dirname(this.database.file);
  }

  /** Sets up the live session of `target`, whose data directory is the context's. */
  async setUp(
    target: LiveSessionTarget,
    options: LiveSessionSetupOptions
  ): Promise<LiveSessionSetup> {
    const { dataDir, campaignId, sessionId, gmPaths } = target;
    const { campaigns, sessions, agentRuntime } = this;
    const dataFile = this.database.file;
    const playMode = options.playMode ?? 'solo';
    const existingCampaign = campaigns.get(campaignId);
    const studio = this.studios.create({
      campaignId,
      campaignName: options.campaignName ?? DEFAULT_CAMPAIGN_NAME,
      agentRuntime,
      playMode
    });
    const { activeCampaign, campaignDir } = ensureLiveCampaign(
      { campaigns, policyFiles: this.policyFiles },
      {
        campaignId,
        campaignName: options.campaignName ?? DEFAULT_CAMPAIGN_NAME,
        playMode,
        dataDir,
        isNewCampaign: !existingCampaign
      }
    );
    const { system } = loadCampaignRuntimeResources({
      campaign: activeCampaign,
      campaignId,
      dataDir,
      systems: this.systems,
      promptBundles: this.promptBundles
    });
    assertAdvancementDerivedStateLookupConfigured({
      system,
      advancementDerivedStateLookup:
        this.rulesLookups.advancementDerivedStateLookup(activeCampaign),
      consumer: 'createLiveSession'
    });
    const campaign = campaignContextOf(activeCampaign);
    const state: LiveSessionState = { activeRuntimeTurnMetadata: null };
    const session = sessionContextOf(
      campaign,
      sessionId,
      () => state.activeRuntimeTurnMetadata ?? undefined
    );

    ensureLiveSessionRecord(sessions, {
      sessionId,
      campaignId,
      title: options.sessionTitle ?? DEFAULT_SESSION_TITLE
    });
    this.narrativeInfluenceService.drainPending(session);
    await this.startup.run(session);

    // The GM gets the tools in process and as a stdio MCP server; each runtime uses the path it
    // supports.
    const gmToolAccess: AgentToolAccess = {
      tools: this.toolRegistries.create({ turnContextAvailable: true }).forSession(session).tools,
      mcpStdio:
        this.mcpServerEntry &&
        buildMcpServerLaunch(this.mcpServerEntry.path, {
          campaignId,
          dataFile,
          systemsRoot: this.systemsOptions.systemsRoot,
          systemId: activeCampaign.systemModuleId,
          systemVersion: activeCampaign.systemModuleVersion,
          sessionId,
          turnContextFile: gmPaths.turnContextFile
        })
    };

    return {
      dataDir,
      dataFile,
      campaignId,
      campaignDir,
      activeCampaign,
      playMode,
      sessionId,
      studio,
      campaign,
      session,
      rulesPackId: rulesPackIdOf(system),
      generateCharacterSuggestion: options.generateCharacterSuggestion,
      state,
      agentRuntime,
      gmToolAccess,
      gmPaths
    };
  }
}
