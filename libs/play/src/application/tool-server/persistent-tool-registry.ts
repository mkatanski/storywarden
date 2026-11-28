import {
  assertAdvancementDerivedStateLookupConfigured,
  createDefaultAdvancementLookup,
  type OwnedRuntimeCollectionsLookup
} from '@storywarden/characters';
import { assertSafePathSegment } from '@storywarden/core/filesystem';
import { assertContainedSegments } from '@storywarden/game-systems';
import type { ToolRegistry } from '@storywarden/core/mcp';
import { createPlayApplication } from '../../play-application';
import { runSessionStartup } from '../live-session/session-startup';
import { AppScope, CampaignScope, SessionScope } from '../scopes';
import { readTurnContextMetadata } from '../../infrastructure/turn-context-file';

type PersistentToolRegistryOptions = {
  campaignId: string;
  dataFile: string;
  /** The folder the pinned module `systemId@systemVersion` is loaded from. */
  systemsRoot: string;
  systemId: string;
  systemVersion: string;
  sessionId: string;
  turnContextFile?: string;
  /**
   * The lookup the derived-state service reads. A module with an advancement provider needs one:
   * without it the registry is refused, unless `defaultAdvancementLookup` asks for the default
   * lookup of the module's provider, as the MCP server process does.
   */
  advancementDerivedStateLookup?: Record<string, unknown>;
  defaultAdvancementLookup?: boolean;
  ownedRuntimeCollectionsLookup?: OwnedRuntimeCollectionsLookup;
};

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

  const { advancementProviders } = appScope;
  const system = appScope.systems.get({
    systemModuleId: options.systemId,
    systemModuleVersion: options.systemVersion
  });
  const advancementDerivedStateLookup =
    options.advancementDerivedStateLookup ??
    (options.defaultAdvancementLookup
      ? createDefaultAdvancementLookup(system, advancementProviders)
      : undefined);
  assertAdvancementDerivedStateLookupConfigured({
    system,
    advancementDerivedStateLookup,
    consumer: 'createPersistentToolRegistry'
  });

  const campaignScope = new CampaignScope(appScope, {
    campaign,
    system,
    advancementDerivedStateLookup,
    ownedRuntimeCollectionsLookup: options.ownedRuntimeCollectionsLookup
  });
  const sessionScope = new SessionScope(campaignScope, {
    sessionId: options.sessionId,
    getEventMetadata: () => readTurnContextMetadata(options.turnContextFile),
    turnContextAvailable: options.turnContextFile !== undefined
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
  // The campaign's files live in a folder named after its id; refuse an id that could not name one
  // before anything opens.
  assertSafePathSegment(options.campaignId, 'campaignId');

  const app = await createPlayApplication({
    env: {},
    dataFile: options.dataFile,
    systemsRoot: options.systemsRoot
  });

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
