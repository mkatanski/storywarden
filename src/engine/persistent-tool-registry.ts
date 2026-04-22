import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createCadenceProjector } from '../cadence/projector.js';
import { createCadenceService } from '../cadence/service.js';
import { createDatabase, runMigrations } from '../db/database.js';
import { createCharacterEffectRepository } from '../db/repositories/character-effect-repository.js';
import { createCharacterDerivedStateRepository } from '../db/repositories/character-derived-state-repository.js';
import { createCharacterRepository } from '../db/repositories/character-repository.js';
import { createCharacterResourceRepository } from '../db/repositories/character-resource-repository.js';
import { createCadenceStateRepository } from '../db/repositories/cadence-state-repository.js';
import { createCampaignRepository } from '../db/repositories/campaign-repository.js';
import { createExplanationRepository } from '../db/repositories/explanation-repository.js';
import { createNarrativeConsequenceRepository } from '../db/repositories/narrative-consequence-repository.js';
import { createNarrativeRefRepository } from '../db/repositories/narrative-ref-repository.js';
import { createPendingNarrativeInfluenceRepository } from '../db/repositories/pending-narrative-influence-repository.js';
import { createProgressionRepository } from '../db/repositories/progression-repository.js';
import { createRelationshipStateRepository } from '../db/repositories/relationship-state-repository.js';
import { createSessionRepository } from '../db/repositories/session-repository.js';
import { createNarrativeThreadRepository } from '../db/repositories/narrative-thread-repository.js';
import { createCharacterStateProjectionService } from '../character-state/projection-service.js';
import { createEffectStateService } from '../character-state/effect-state-service.js';
import { createRecoveryService } from '../character-state/recovery-service.js';
import { createResourceStateService } from '../character-state/resource-state-service.js';
import { createCharacterService } from '../characters/service.js';
import {
  assertAdvancementDerivedStateLookupConfigured,
  createAdvancementDerivedStateService
} from '../advancement-derived-state/service.js';
import { rebuildCharacterDerivedStateIfStale } from '../advancement-derived-state/runtime-repair.js';
import { createCheckpointService } from './checkpoints.js';
import { createNarrativeToolAdapter } from './narrative-tool-adapter.js';
import { createRuntimeToolAdapter } from './runtime-tool-adapter.js';
import { createToolRegistry } from './tool-registry.js';
import { createEventLog } from '../memory/event-log.js';
import { loadSystemModule } from '../modules/module-loader.js';
import { resolveContainedPath } from '../modules/module-root.js';
import { createResolutionService } from '../resolution/service.js';
import type { ResolutionResult } from '../resolution/types.js';
import { createRulesPackFromModule } from '../rules/rules-pack.js';
import { createRulesService } from '../rules/rules-service.js';
import { createNarrativeRefResolver } from '../narrative-state/ref-resolver.js';
import { createNarrativeStateService } from '../narrative-state/service.js';
import {
  buildCheckpointSnapshot,
  coerceSceneState,
  DEFAULT_SCENE_STATE
} from '../session/support.js';

type PersistentToolRegistryOptions = {
  campaignId: string;
  dataFile: string;
  systemsRoot: string;
  systemId: string;
  systemVersion: string;
  sessionId: string;
  turnContextFile?: string;
  advancementDerivedStateLookup?: Record<string, unknown>;
};

function toDirectoryUrl(dir: string) {
  const url = pathToFileURL(dir);
  return url.href.endsWith('/') ? url : new URL(`${url.href}/`);
}

function assertContainedSystemPath(rootDir: string, ...segments: string[]) {
  const rootRealPath = fs.realpathSync(rootDir);
  const absolutePath = path.resolve(rootRealPath, ...segments);
  const lexicalRelativePath = path.relative(rootRealPath, absolutePath);

  if (
    lexicalRelativePath.startsWith('..') ||
    path.isAbsolute(lexicalRelativePath)
  ) {
    throw new Error(
      `Resolved module root path "${path.join(...segments)}" escapes systems root "${rootDir}"`
    );
  }
}

function resolutionEventVisibility(result: ResolutionResult) {
  return result.rollVisibility === 'hidden' || result.target.visibility === 'hidden'
    ? 'gm_hidden'
    : 'public';
}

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

export function createPersistentToolRegistry(options: PersistentToolRegistryOptions) {
  const db = createDatabase(options.dataFile);
  assertContainedSystemPath(options.systemsRoot, options.systemId, options.systemVersion);

  runMigrations(db);

  const campaigns = createCampaignRepository(db);
  const characters = createCharacterRepository(db);
  const characterDerivedState = createCharacterDerivedStateRepository(db);
  const characterResources = createCharacterResourceRepository(db);
  const characterEffects = createCharacterEffectRepository(db);
  const progression = createProgressionRepository(db);
  const cadenceState = createCadenceStateRepository(db);
  const sessions = createSessionRepository(db);
  const checkpointService = createCheckpointService(db);
  const eventLog = createEventLog(db);
  const rules = createRulesService(db);
  const explanations = createExplanationRepository(db);
  const narrativeRefs = createNarrativeRefRepository(db);
  const pendingNarrativeInfluences = createPendingNarrativeInfluenceRepository(db);
  const relationships = createRelationshipStateRepository(db);
  const narrativeConsequences = createNarrativeConsequenceRepository(db);
  const narrativeThreads = createNarrativeThreadRepository(db);
  const campaign = campaigns.get(options.campaignId);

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

  const session = sessions.get(options.sessionId);

  if (!session) {
    throw new Error(`Missing session: ${options.sessionId}`);
  }

  if (session.campaignId !== options.campaignId) {
    throw new Error(
      `Session ${options.sessionId} belongs to campaign ${session.campaignId}, but registry requested campaign ${options.campaignId}`
    );
  }

  const system = loadSystemModule(
    toDirectoryUrl(
      resolveContainedPath(options.systemsRoot, options.systemId, options.systemVersion)
    )
  );
  assertAdvancementDerivedStateLookupConfigured({
    system,
    advancementDerivedStateLookup: options.advancementDerivedStateLookup,
    consumer: 'createPersistentToolRegistry'
  });
  const advancementDerivedStateService = system.advancementDerivedActorState
    ? createAdvancementDerivedStateService({
        system,
        repo: characterDerivedState
      })
    : undefined;

  const transaction = <T>(work: () => T) => db.transaction(work)();
  const projectionService = createCharacterStateProjectionService({
    resourceRepo: characterResources,
    effectRepo: characterEffects,
    resources: system.resources,
    effects: system.effects
  });
  const resourceStateService = createResourceStateService({
    resourceRepo: characterResources,
    resources: system.resources.resources
  });
  const effectStateService = createEffectStateService({
    effectRepo: characterEffects,
    effectDefinitions: system.effects.effects
  });
  const recoveryService = createRecoveryService({
    recoveries: system.resources.recoveries,
    resourceDefinitions: system.resources.resources,
    effectDefinitions: system.effects.effects,
    resourceService: resourceStateService,
    effectService: effectStateService,
    transaction
  });
  const characterService = createCharacterService({
    dataDir: path.dirname(options.dataFile),
    repo: characters,
    transaction,
    projectionService,
    advancementDerivedStateService,
    advancementDerivedStateLookup: options.advancementDerivedStateLookup,
    system
  });
  const runtimeToolAdapter = createRuntimeToolAdapter({
    campaignId: options.campaignId,
    effectRepo: characterEffects,
    effectStateService,
    eventLog,
    getEventMetadata: () => readTurnContextMetadata(options.turnContextFile),
    resourceRepo: characterResources,
    resourceStateService,
    recoveryService,
    sessionId: options.sessionId,
    systemModuleId: options.systemId,
    systemModuleVersion: options.systemVersion,
    characters,
    transaction
  });
  const narrativeRefResolver = createNarrativeRefResolver({
    campaignId: options.campaignId,
    campaigns,
    characters,
    narrativeRefs
  });
  const narrativeStateService = createNarrativeStateService({
    campaignId: options.campaignId,
    definitions: system.narrative?.definitions,
    resolver: narrativeRefResolver,
    refs: narrativeRefs,
    relationships,
    consequences: narrativeConsequences,
    threads: narrativeThreads
  });
  const narrativeToolAdapter = createNarrativeToolAdapter({
    campaignId: options.campaignId,
    eventLog,
    explanations,
    pendingNarrativeInfluences,
    narrativeStateService,
    sessionId: options.sessionId,
    transaction,
    getEventMetadata: () => readTurnContextMetadata(options.turnContextFile)
  });
  const isScopedCharacter = (
    character: ReturnType<typeof characters.get>
  ): character is NonNullable<ReturnType<typeof characters.get>> =>
    !!character &&
    character.campaignId === options.campaignId &&
    character.systemModuleId === options.systemId &&
    character.systemModuleVersion === options.systemVersion;
  const assertScopedCharacter = (characterId: string) => {
    const character = characters.get(characterId);

    if (!isScopedCharacter(character)) {
      throw new Error(`Character not found: ${characterId}`);
    }

    return character;
  };
  const listScopedCharacterSummaries = () =>
    characters
      .listSummaries(options.campaignId)
      .filter((summary) => isScopedCharacter(characters.get(summary.id)));
  const cadenceDefinitions = system.cadence?.definitions ?? {
    initiative: undefined,
    counters: [],
    actionSlots: [],
    travelPaces: [],
    restKinds: []
  };
  const cadenceProjector = createCadenceProjector({
    state: cadenceState,
    cadenceDefinitions
  });
  const cadenceService = createCadenceService({
    sessionId: options.sessionId,
    progression,
    cadenceState,
    projector: cadenceProjector,
    cadenceDefinitions,
    eventLog,
    listCharacterIds: () => listScopedCharacterSummaries().map((summary) => summary.id),
    effectService: effectStateService,
    recoveryService,
    getEventMetadata: () => readTurnContextMetadata(options.turnContextFile),
    transaction
  });
  const getScopedResolutionCharacter = (id: string) => {
    const character = characters.get(id);

    if (!isScopedCharacter(character)) {
      return null;
    }
    return character;
  };
  const resolutionService = createResolutionService({
    profiles: system.resolution?.profiles ?? [],
    getCharacter: getScopedResolutionCharacter
  });
  const rulesPack = createRulesPackFromModule(system);
  const rulesPackId = rulesPack.id;

  rules.indexPack(rulesPack);

  const commitCharacterReconciliation = <
    T extends { characterId: string; reconciliation: unknown }
  >(
    work: () => T,
    appendEvents: (result: T) => void
  ) =>
    transaction(() => {
      const result = work();
      appendEvents(result);
      return result;
    });

  const reconciliationChanged = (reconciliation: {
    initializedResources: string[];
    clampedResources: Array<unknown>;
    maxValueChangedResources: Array<unknown>;
    visibilityChangedResources: Array<unknown>;
  }) =>
    reconciliation.initializedResources.length > 0 ||
    reconciliation.clampedResources.length > 0 ||
    reconciliation.maxValueChangedResources.length > 0 ||
    reconciliation.visibilityChangedResources.length > 0;

  transaction(() => {
    for (const { id } of characters.listByCampaign(options.campaignId)) {
      const character = characters.get(id);

      if (!character) {
        continue;
      }

      if (
        character.systemModuleId !== options.systemId ||
        character.systemModuleVersion !== options.systemVersion
      ) {
        continue;
      }

      const repaired = rebuildCharacterDerivedStateIfStale({
        character,
        advancementDerivedStateService,
        advancementDerivedStateLookup: options.advancementDerivedStateLookup,
        characterRepo: characters,
        mappings: system.character.mappings
      });

      const reconciliation = projectionService.reconcileCharacterState({
        character: repaired.character,
        trigger: 'startup'
      });

      if (!reconciliationChanged(reconciliation)) {
        continue;
      }

      runtimeToolAdapter.appendCharacterStateReconciledEvent({
        characterId: character.id,
        reconciliation
      });
    }
  });

  return createToolRegistry({
    lookupRule: async (query) => {
      const hits = rules.search(query, { packId: rulesPackId }).slice(0, 5);

      eventLog.append(options.sessionId, 'rules_lookup', { query });

      return hits;
    },
    getCompendiumEntry: async (input) =>
      rules.getCompendiumEntry({
        packId: rulesPackId,
        kind: input.kind,
        idOrName: input.idOrName
      }),
    searchCompendium: async (input) =>
      rules.searchCompendium({
        packId: rulesPackId,
        kind: input.kind,
        query: input.query,
        filters: input.filters
      }),
    getRelatedCompendium: async (input) =>
      rules.getRelated({
        packId: rulesPackId,
        ref: input.ref,
        direction: input.direction,
        relationshipKinds: input.relationshipKinds,
        targetKinds: input.targetKinds,
        limit: input.limit
      }),
    buildPlayRulesBundle: async (input) =>
      rules.buildPlayBundle({
        packId: rulesPackId,
        recipeId: input.recipeId,
        focusRefs: input.focusRefs
      }),
    loadScene: async () => sessions.getSceneState(options.sessionId) ?? DEFAULT_SCENE_STATE,
    saveScene: async (input) => {
      const current = sessions.getSceneState(options.sessionId) ?? DEFAULT_SCENE_STATE;
      const next = coerceSceneState(input as Record<string, unknown>, current);

      sessions.setSceneState(options.sessionId, next);
      eventLog.append(options.sessionId, 'scene_updated', next);

      return { ok: true, scene: next };
    },
    saveCheckpoint: async (label) => {
      const session = sessions.get(options.sessionId);

      if (!session) {
        throw new Error(`Missing session: ${options.sessionId}`);
      }

      const scene = sessions.getSceneState(options.sessionId) ?? DEFAULT_SCENE_STATE;
      const snapshot = buildCheckpointSnapshot({
        campaignId: session.campaignId,
        recap: session.recap,
        scene,
        sessionId: options.sessionId,
        sessions: {
          ...sessions,
          listCharacterSummaries: () => listScopedCharacterSummaries()
        },
        events: eventLog
      });
      const checkpointId = checkpointService.save(label, snapshot);

      eventLog.append(options.sessionId, 'checkpoint_saved', {
        checkpointId,
        label
      });

      return checkpointId;
    },
    loadCheckpoint: async (checkpointId) => checkpointService.load(checkpointId),
    listCharacters: async () => listScopedCharacterSummaries(),
    exportCharacter: async ({ characterId }) => {
      assertScopedCharacter(characterId);
      return characterService.exportCharacter({
        campaignId: options.campaignId,
        characterId
      });
    },
    reloadCharacter: async ({ characterId }) => {
      assertScopedCharacter(characterId);
      commitCharacterReconciliation(
        () => ({
          characterId,
          ...characterService.reloadCharacter({
            campaignId: options.campaignId,
            characterId
          })
        }),
        ({ characterId, reconciliation }) => {
          runtimeToolAdapter.appendCharacterStateReconciledEvent({
            characterId,
            reconciliation
          });
        }
      );
      return { ok: true as const };
    },
    getCadenceState: async () => cadenceService.getCadenceState(),
    executeCadence: async (command) => cadenceService.execute(command),
    ...runtimeToolAdapter.handlers,
    ...narrativeToolAdapter.handlers,
    resolveCheck: async (input) => {
      const result = resolutionService.resolveCheck(input);
      eventLog.append(
        options.sessionId,
        'resolution_resolved',
        result,
        resolutionEventVisibility(result)
      );
      return result;
    },
    resolveSave: async (input) => {
      const result = resolutionService.resolveSave(input);
      eventLog.append(
        options.sessionId,
        'resolution_resolved',
        result,
        resolutionEventVisibility(result)
      );
      return result;
    },
    resolveAttack: async (input) => {
      const result = resolutionService.resolveAttack(input);
      eventLog.append(
        options.sessionId,
        'resolution_resolved',
        result,
        resolutionEventVisibility(result)
      );
      return result;
    },
    resolveContest: async (input) => {
      const result = resolutionService.resolveContest(input);
      eventLog.append(
        options.sessionId,
        'resolution_resolved',
        result,
        resolutionEventVisibility(result)
      );
      return result;
    }
  });
}
