import { assertAdvancementDerivedStateLookupConfigured } from '#domains/actors/index.js';
import { loadPinnedSystemModule } from '#system-modules/module-loader.js';
import { assertContainedSegments } from '#system-modules/module-root.js';
import {
  createCampaignRuntime,
  createSessionRuntime,
  openStorage,
  runSessionStartup,
  type OwnedRuntimeCollectionsLookup
} from './index.js';
import { readTurnContextMetadata } from './mcp-server-process.js';
import { createToolRegistry, type ToolRegistry } from '#tools/registry.js';

type PersistentToolRegistryOptions = {
  campaignId: string;
  dataFile: string;
  systemsRoot: string;
  systemId: string;
  systemVersion: string;
  sessionId: string;
  turnContextFile?: string;
  advancementDerivedStateLookup?: Record<string, unknown>;
  ownedRuntimeCollectionsLookup?: OwnedRuntimeCollectionsLookup;
};

export function createPersistentToolRegistry(options: PersistentToolRegistryOptions): ToolRegistry {
  assertContainedSegments(options.systemsRoot, options.systemId, options.systemVersion);

  const storage = openStorage(options.dataFile);
  const campaign = storage.repos.campaigns.get(options.campaignId);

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

  const session = storage.repos.sessions.get(options.sessionId);

  if (!session) {
    throw new Error(`Missing session: ${options.sessionId}`);
  }

  if (session.campaignId !== options.campaignId) {
    throw new Error(
      `Session ${options.sessionId} belongs to campaign ${session.campaignId}, but registry requested campaign ${options.campaignId}`
    );
  }

  const system = loadPinnedSystemModule(
    options.systemsRoot,
    options.systemId,
    options.systemVersion
  );
  assertAdvancementDerivedStateLookupConfigured({
    system,
    advancementDerivedStateLookup: options.advancementDerivedStateLookup,
    consumer: 'createPersistentToolRegistry'
  });

  const campaignRuntime = createCampaignRuntime(storage, {
    campaign,
    system,
    advancementDerivedStateLookup: options.advancementDerivedStateLookup,
    ownedRuntimeCollectionsLookup: options.ownedRuntimeCollectionsLookup
  });
  const sessionRuntime = createSessionRuntime(campaignRuntime, {
    sessionId: options.sessionId,
    getEventMetadata: () => readTurnContextMetadata(options.turnContextFile),
    turnContextAvailable: options.turnContextFile !== undefined
  });

  runSessionStartup(sessionRuntime);

  return createToolRegistry(sessionRuntime.toolContext);
}
