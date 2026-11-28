import {
  type AdvancementDerivedStateProviderRegistry,
  assertAdvancementDerivedStateLookupConfigured,
  type OwnedRuntimeCollectionsLookup
} from '@storywarden/characters';
import {
  loadPinnedSystemModule,
  assertContainedSegments,
  type LoadedSystemModule,
  builtInAdvancementProviders
} from '@storywarden/game-systems';
import type { ToolRegistry } from '@storywarden/core/mcp';
import { createPlayApplication } from '../../play-application';
import { saveSessionCheckpoint } from '../live-session/checkpoint-saving';
import { runSessionStartup } from '../live-session/session-startup';
import { AppScope, CampaignScope, SessionScope } from '../scopes';
import { readTurnContextMetadata } from '../../infrastructure/turn-context-file';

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

/** The tools of one session, served from an application context of their own. */
export type SessionTools = {
  readonly registry: ToolRegistry;
  /** Closes the application context, and with it the database connection; twice is safe. */
  close(): Promise<void>;
};

/**
 * Checks that the campaign and the session exist and fit the requested pin, then builds the
 * session's scopes on `appScope`, runs the startup step and returns the session's tool registry.
 */
function buildSessionToolRegistry(
  appScope: AppScope,
  options: PersistentToolRegistryOptions
): ToolRegistry {
  const campaign = appScope.campaign.campaigns.get(options.campaignId);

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

  const session = appScope.campaign.sessions.get(options.sessionId);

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

  const campaignScope = new CampaignScope(appScope, {
    campaign,
    system,
    advancementProviders,
    advancementDerivedStateLookup: options.advancementDerivedStateLookup,
    ownedRuntimeCollectionsLookup: options.ownedRuntimeCollectionsLookup
  });
  const sessionScope = new SessionScope(campaignScope, {
    sessionId: options.sessionId,
    getEventMetadata: () => readTurnContextMetadata(options.turnContextFile),
    turnContextAvailable: options.turnContextFile !== undefined,
    saveCheckpoint: (label) => saveSessionCheckpoint(campaignScope, options.sessionId, label)
  });

  runSessionStartup(sessionScope);

  return sessionScope.tools.registry;
}

/**
 * The tools of one session on the database at `dataFile`, in an application context that the
 * returned `close()` closes. When a check or the startup step fails, the context is closed before
 * the error is rethrown. The context reads no environment: the database file comes from the
 * options, and nothing here runs an agent.
 */
export async function createPersistentToolRegistry(
  options: PersistentToolRegistryOptions
): Promise<SessionTools> {
  assertContainedSegments(options.systemsRoot, options.systemId, options.systemVersion);

  const app = await createPlayApplication({ env: {}, dataFile: options.dataFile });

  try {
    return {
      registry: buildSessionToolRegistry(AppScope.fromContext(app), options),
      close: () => app.close()
    };
  } catch (error) {
    await app.close();
    throw error;
  }
}
