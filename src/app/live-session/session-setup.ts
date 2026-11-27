import path from 'node:path';
import { assertAdvancementDerivedStateLookupConfigured } from '#domains/actors/advancement/service.js';
import { loadConfig, type EnvInput } from '#infra/config/env.js';
import type { AppConfig } from '#infra/config/types.js';
import type { PlayMode } from '#domains/campaign/types.js';
import { assertSafePathSegment } from '#infra/filesystem/path-segment.js';
import { createPolicyService } from '#domains/campaign/policy/policy-service.js';
import {
  createCampaignRuntime,
  createSessionRuntime,
  openStorage,
  runSessionStartup,
  type Storage
} from '#composition/index.js';
import { DEFAULT_SCENE_STATE } from '#domains/campaign/sessions/support.js';
import { createToolRegistry } from '#tools/registry.js';
import { drainPendingNarrativeInfluencesForSession } from '#tools/support/narrative-influence.js';
import { buildCampaignDir, ensureCampaignPolicyFile } from '#domains/campaign/campaign-files.js';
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
import { loadCampaignRuntimeResources } from './runtime-resources.js';
import type { LiveSessionOptions, LiveSessionState } from './types.js';

function defaultSessionIdForCampaign(campaignId: string) {
  return `${campaignId}-session`;
}

function createLiveDatabase(config: AppConfig, options?: LiveSessionOptions) {
  const dataDir = path.resolve(options?.dataDir ?? config.dataDir);
  return {
    dataDir,
    dataFile: path.join(dataDir, 'codex-dm.sqlite')
  };
}

/**
 * Ensures the campaign row exists (pinned to the default module on first use), and writes the
 * default policy file only for a campaign this call created.
 */
function ensureLiveCampaign(
  campaigns: Storage['repos']['campaigns'],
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
  sessions: Storage['repos']['sessions'],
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
 * Opens storage, ensures the campaign and session, builds the campaign and session runtimes, runs
 * the startup step, and builds the tool registry. Everything a live session needs before it can
 * take input.
 */
export function setUpLiveSession(env: EnvInput, options: LiveSessionOptions) {
  const config: AppConfig = loadConfig(env);
  const { dataDir, dataFile } = createLiveDatabase(config, options);
  const storage = openStorage(dataFile);
  const { campaigns, sessions, policyVersions } = storage.repos;
  const campaignId = assertSafePathSegment(options.campaignId ?? DEFAULT_CAMPAIGN_ID, 'campaignId');
  const playMode = options.playMode ?? 'solo';
  const sessionId = options.sessionId ?? defaultSessionIdForCampaign(campaignId);
  const existingCampaign = campaigns.get(campaignId);
  const studio = createLocalStudio(env, {
    campaignId,
    campaignName: options.campaignName ?? DEFAULT_CAMPAIGN_NAME,
    dataDir,
    generateDraft: options.generateDraft,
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
    dataDir
  });
  assertAdvancementDerivedStateLookupConfigured({
    system: initialResources.system,
    advancementDerivedStateLookup: options.advancementDerivedStateLookup,
    consumer: 'createLiveSession'
  });
  const campaignRuntime = createCampaignRuntime(storage, {
    campaign: activeCampaign,
    system: initialResources.system,
    advancementDerivedStateLookup: options.advancementDerivedStateLookup,
    ownedRuntimeCollectionsLookup: options.ownedRuntimeCollectionsLookup,
    generateCharacterSuggestion: options.generateCharacterSuggestion
  });
  const policyService = createPolicyService({
    campaignDir,
    campaignId,
    sessionId,
    campaigns,
    policyVersions,
    eventLog: storage.eventLog
  });
  const state: LiveSessionState = { activeRuntimeTurnMetadata: null, activeCharacterDraft: null };

  ensureLiveSessionRecord(sessions, {
    sessionId,
    campaignId,
    title: options.sessionTitle ?? DEFAULT_SESSION_TITLE
  });

  const sessionRuntime = createSessionRuntime(campaignRuntime, {
    sessionId,
    getEventMetadata: () => state.activeRuntimeTurnMetadata ?? undefined,
    turnContextAvailable: true
  });

  drainPendingNarrativeInfluencesForSession(sessionRuntime.toolContext, sessionId);
  runSessionStartup(sessionRuntime);

  const registry = createToolRegistry(sessionRuntime.toolContext);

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
    studio,
    campaignRuntime,
    sessionRuntime,
    policyService,
    registry,
    state
  };
}

export type LiveSessionSetup = ReturnType<typeof setUpLiveSession>;
