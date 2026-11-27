import {
  type AdvancementDerivedStateProviderRegistry,
  assertAdvancementDerivedStateLookupConfigured,
  type OwnedRuntimeCollectionsLookup
} from '#domains/actors/index.js';
import {
  loadPinnedSystemModule,
  assertContainedSegments,
  type LoadedSystemModule
} from '#domains/game-system/index.js';
import {
  builtInAdvancementProviders,
  createCampaignRuntime,
  createSessionRuntime,
  openStorage
} from '#composition/index.js';
import { saveSessionCheckpoint } from '../live-session/checkpoint-saving.js';
import { runSessionStartup } from '../live-session/session-startup.js';
import { readTurnContextMetadata } from './turn-context-file.js';
import { createToolRegistry, type ToolRegistry } from '#tools/registry.js';

type PersistentToolRegistryOptions = {
  campaignId: string;
  dataFile: string;
  systemsRoot: string;
  systemId: string;
  systemVersion: string;
  sessionId: string;
  turnContextFile?: string;
  /** The registry the pinned module is validated against; defaults to the built-in providers. */
  advancementProviders?: AdvancementDerivedStateProviderRegistry;
  /**
   * The module `systemId@systemVersion` under `systemsRoot`, when the caller has loaded it with
   * the same registry already. Otherwise it is loaded here, after the campaign and session checks.
   * A module with another id or version is refused.
   */
  system?: LoadedSystemModule;
  advancementDerivedStateLookup?: Record<string, unknown>;
  ownedRuntimeCollectionsLookup?: OwnedRuntimeCollectionsLookup;
};

/** The module the caller passed, checked against the requested pin, or else the loaded one. */
function resolvePinnedSystem(
  options: PersistentToolRegistryOptions,
  advancementProviders: AdvancementDerivedStateProviderRegistry
): LoadedSystemModule {
  const { system, systemsRoot, systemId, systemVersion } = options;

  if (!system) {
    return loadPinnedSystemModule(systemsRoot, systemId, systemVersion, advancementProviders);
  }

  if (system.id !== systemId || system.version !== systemVersion) {
    throw new Error(
      `createPersistentToolRegistry was given the module ${system.id}@${system.version}, but registry requested ${systemId}@${systemVersion}`
    );
  }

  return system;
}

export function createPersistentToolRegistry(options: PersistentToolRegistryOptions): ToolRegistry {
  assertContainedSegments(options.systemsRoot, options.systemId, options.systemVersion);

  const storage = openStorage(options.dataFile);
  const campaign = storage.campaign.campaigns.get(options.campaignId);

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

  const session = storage.campaign.sessions.get(options.sessionId);

  if (!session) {
    throw new Error(`Missing session: ${options.sessionId}`);
  }

  if (session.campaignId !== options.campaignId) {
    throw new Error(
      `Session ${options.sessionId} belongs to campaign ${session.campaignId}, but registry requested campaign ${options.campaignId}`
    );
  }

  const advancementProviders = options.advancementProviders ?? builtInAdvancementProviders;
  const system = resolvePinnedSystem(options, advancementProviders);
  assertAdvancementDerivedStateLookupConfigured({
    system,
    advancementDerivedStateLookup: options.advancementDerivedStateLookup,
    consumer: 'createPersistentToolRegistry'
  });

  const campaignRuntime = createCampaignRuntime(storage, {
    campaign,
    system,
    advancementProviders,
    advancementDerivedStateLookup: options.advancementDerivedStateLookup,
    ownedRuntimeCollectionsLookup: options.ownedRuntimeCollectionsLookup
  });
  const sessionRuntime = createSessionRuntime(campaignRuntime, {
    sessionId: options.sessionId,
    getEventMetadata: () => readTurnContextMetadata(options.turnContextFile),
    turnContextAvailable: options.turnContextFile !== undefined,
    saveCheckpoint: (label) => saveSessionCheckpoint(campaignRuntime, options.sessionId, label)
  });

  runSessionStartup(sessionRuntime);

  return createToolRegistry(sessionRuntime.toolContext);
}
