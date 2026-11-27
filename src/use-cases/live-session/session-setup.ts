import path from 'node:path';
import { assertAdvancementDerivedStateLookupConfigured } from '#domains/actors/index.js';
import { loadConfig, type EnvInput } from '#infra/config/env.js';
import type { AppConfig } from '#infra/config/types.js';
import {
  type CampaignRepository,
  type PlayMode,
  type SessionRepository,
  DEFAULT_SCENE_STATE,
  buildCampaignDir,
  ensureCampaignPolicyFile
} from '#domains/campaign/index.js';
import { assertSafePathSegment } from '#infra/filesystem/path-segment.js';
import {
  builtInAdvancementProviders,
  createCampaignRuntime,
  createSessionRuntime,
  type Storage
} from '#composition/index.js';
import { buildMcpServerLaunch } from '../tool-server/launch.js';
import { createAgentRuntime } from '#infra/ai/create-agent-runtime.js';
import type { AgentToolAccess } from '#infra/ai/runtime.js';
import { createToolRegistry } from '#tools/registry.js';
import { drainPendingNarrativeInfluencesForSession } from '#tools/support/narrative-influence.js';
import { createLocalStudio } from '../studio.js';
import {
  DEFAULT_CAMPAIGN_ID,
  DEFAULT_CAMPAIGN_LOCALE,
  DEFAULT_CAMPAIGN_NAME,
  DEFAULT_CAMPAIGN_POLICY_VERSION,
  DEFAULT_CAMPAIGN_SYSTEM_MODULE_ID,
  DEFAULT_CAMPAIGN_SYSTEM_MODULE_VERSION,
  DEFAULT_SESSION_TITLE
} from './defaults.js';
import { saveSessionCheckpoint } from './checkpoint-saving.js';
import { gmSessionPaths } from './gm/paths.js';
import { loadCampaignRuntimeResources } from './runtime-resources.js';
import { runSessionStartup } from './session-startup.js';
import type { LiveSessionOptions, LiveSessionState } from './types.js';

function defaultSessionIdForCampaign(campaignId: string) {
  return `${campaignId}-session`;
}

/** The database file in a data directory; one process opens one storage on it. */
export function databaseFileIn(dataDir: string) {
  return path.join(dataDir, 'codex-dm.sqlite');
}

/**
 * What a live session plays and where: the config, the data directory, the campaign and session
 * ids, and the GM's paths. Checks both ids as path segments; opens and writes nothing, so a caller
 * that opens storage for the session runs it first.
 */
export function resolveLiveSessionTarget(env: EnvInput, options: LiveSessionOptions) {
  const config: AppConfig = loadConfig(env);
  const dataDir = path.resolve(options.dataDir ?? config.dataDir);
  const campaignId = assertSafePathSegment(options.campaignId ?? DEFAULT_CAMPAIGN_ID, 'campaignId');
  const sessionId = options.sessionId ?? defaultSessionIdForCampaign(campaignId);
  const gmPaths = gmSessionPaths(dataDir, campaignId, sessionId);

  return { config, dataDir, campaignId, sessionId, gmPaths };
}

export type LiveSessionTarget = ReturnType<typeof resolveLiveSessionTarget>;

/**
 * Ensures the campaign row exists (pinned to the default module on first use), and writes the
 * default policy file only for a campaign this call created.
 */
function ensureLiveCampaign(
  campaigns: CampaignRepository,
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
    ensureCampaignPolicyFile({
      campaignDir,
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
 * On the caller's storage: ensures the campaign and session, builds the campaign and session
 * runtimes, runs the startup step, and builds the GM's tool access and agent runtime. Everything a
 * live session needs before it can take input. The target's data directory is the storage's.
 */
export function setUpLiveSession(
  storage: Storage,
  target: LiveSessionTarget,
  env: EnvInput,
  options: LiveSessionOptions
) {
  const { config, dataDir, campaignId, sessionId, gmPaths } = target;
  const { dataFile } = storage;
  const playMode = options.playMode ?? 'solo';
  const { campaigns, sessions } = storage.campaign;
  const agentRuntime = options.agentRuntime ?? createAgentRuntime(config.ai);
  const advancementProviders = options.advancementProviders ?? builtInAdvancementProviders;
  const existingCampaign = campaigns.get(campaignId);
  const studio = createLocalStudio(storage, env, {
    campaignId,
    campaignName: options.campaignName ?? DEFAULT_CAMPAIGN_NAME,
    agentRuntime,
    playMode
  });
  const { activeCampaign, campaignDir } = ensureLiveCampaign(campaigns, {
    campaignId,
    campaignName: options.campaignName ?? DEFAULT_CAMPAIGN_NAME,
    playMode,
    dataDir,
    isNewCampaign: !existingCampaign
  });
  const initialResources = loadCampaignRuntimeResources({
    campaign: activeCampaign,
    campaignId,
    dataDir,
    advancementProviders
  });
  assertAdvancementDerivedStateLookupConfigured({
    system: initialResources.system,
    advancementDerivedStateLookup: options.advancementDerivedStateLookup,
    consumer: 'createLiveSession'
  });
  const campaignRuntime = createCampaignRuntime(storage, {
    campaign: activeCampaign,
    system: initialResources.system,
    advancementProviders,
    advancementDerivedStateLookup: options.advancementDerivedStateLookup,
    ownedRuntimeCollectionsLookup: options.ownedRuntimeCollectionsLookup,
    generateCharacterSuggestion: options.generateCharacterSuggestion
  });
  const state: LiveSessionState = { activeRuntimeTurnMetadata: null };

  ensureLiveSessionRecord(sessions, {
    sessionId,
    campaignId,
    title: options.sessionTitle ?? DEFAULT_SESSION_TITLE
  });

  const saveCheckpoint = (label: string) =>
    saveSessionCheckpoint(campaignRuntime, sessionId, label);
  const sessionRuntime = createSessionRuntime(campaignRuntime, {
    sessionId,
    getEventMetadata: () => state.activeRuntimeTurnMetadata ?? undefined,
    turnContextAvailable: true,
    saveCheckpoint
  });

  drainPendingNarrativeInfluencesForSession(sessionRuntime.toolContext, sessionId);
  runSessionStartup(sessionRuntime);

  const registry = createToolRegistry(sessionRuntime.toolContext);
  // The GM gets the tools in process and as a stdio MCP server; each runtime uses the path it
  // supports.
  const gmToolAccess: AgentToolAccess = {
    tools: registry.tools,
    mcpStdio: buildMcpServerLaunch({
      campaignId,
      dataFile,
      systemId: activeCampaign.systemModuleId,
      systemVersion: activeCampaign.systemModuleVersion,
      sessionId,
      turnContextFile: gmPaths.turnContextFile
    })
  };

  return {
    config,
    dataDir,
    dataFile,
    storage,
    campaignId,
    campaignDir,
    activeCampaign,
    playMode,
    sessionId,
    advancementProviders,
    studio,
    campaignRuntime,
    sessionRuntime,
    saveCheckpoint,
    policyService: sessionRuntime.campaign.policyService,
    state,
    agentRuntime,
    gmToolAccess,
    gmPaths
  };
}

export type LiveSessionSetup = ReturnType<typeof setUpLiveSession>;
