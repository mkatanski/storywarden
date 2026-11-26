import fs from 'node:fs';
import { assertAdvancementDerivedStateLookupConfigured } from '../advancement-derived-state/service.js';
import { loadPinnedSystemModule } from '../modules/module-loader.js';
import { assertContainedSegments } from '../modules/module-root.js';
import {
  createCampaignRuntime,
  createSessionRuntime,
  openStorage,
  runSessionStartup,
  type OwnedRuntimeCollectionsLookup
} from '../runtime/index.js';
import { createToolRegistry, type ToolRegistry } from '../tools/registry.js';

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

function readTurnContextMetadata(turnContextFile?: string) {
  if (!turnContextFile) {
    return undefined;
  }

  try {
    const parsed = JSON.parse(fs.readFileSync(turnContextFile, 'utf8')) as {
      policyVersionId?: unknown;
      turnId?: unknown;
    };
    const policyVersionId = parsed.policyVersionId;

    if (parsed.turnId === undefined && policyVersionId === undefined) {
      return undefined;
    }

    if (
      typeof parsed.turnId !== 'string' ||
      parsed.turnId.trim().length === 0 ||
      typeof policyVersionId !== 'number' ||
      !Number.isInteger(policyVersionId)
    ) {
      throw new Error(`Invalid turn context file: ${turnContextFile}`);
    }

    return {
      turnId: parsed.turnId,
      policyVersionId
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return undefined;
    }

    throw error;
  }
}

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
