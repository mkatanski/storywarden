import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createCadenceProjector } from '../cadence/projector.js';
import { createCadenceService } from '../cadence/service.js';
import type { PackScopedRef } from '../capabilities/types.js';
import { createDatabase, runMigrations } from '../db/database.js';
import { createCharacterDerivedStateRepository } from '../db/repositories/character-derived-state-repository.js';
import { createCharacterRepository } from '../db/repositories/character-repository.js';
import { createEncounterEntityRepository } from '../db/repositories/encounter-entity-repository.js';
import { createOwnedItemRepository } from '../db/repositories/owned-item-repository.js';
import { createPreparedPowerRepository } from '../db/repositories/prepared-power-repository.js';
import { createRuntimeSubjectEffectRepository } from '../db/repositories/runtime-subject-effect-repository.js';
import { createRuntimeSubjectResourceRepository } from '../db/repositories/runtime-subject-resource-repository.js';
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
import { bridgeToolRegistries, createLegacyToolRegistry } from './tool-registry.js';
import { createEventLog } from '../memory/event-log.js';
import { loadSystemModule } from '../modules/module-loader.js';
import { resolveContainedPath } from '../modules/module-root.js';
import { createResolutionService } from '../resolution/service.js';
import type { ResolutionResult } from '../resolution/types.js';
import { createRulesPackFromModule } from '../rules/rules-pack.js';
import { createRulesService } from '../rules/rules-service.js';
import { createNarrativeRefResolver } from '../narrative-state/ref-resolver.js';
import { createNarrativeStateService } from '../narrative-state/service.js';
import { createEntityInstantiationService } from '../entity-instantiation/service.js';
import { createOwnedRuntimeCollectionsService } from '../owned-runtime-collections/service.js';
import type { OwnedItemInstance } from '../owned-runtime-collections/types.js';
import {
  buildCheckpointSnapshot,
  coerceSceneState,
  DEFAULT_SCENE_STATE
} from '../session/support.js';
import { promiseTry } from '../core/promise-try.js';
import type { ToolContext } from '../tools/context.js';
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
  ownedRuntimeCollectionsLookup?: {
    isItemAssignmentLegal?: (input: {
      character: Record<string, unknown>;
      item: OwnedItemInstance;
    }) => boolean;
    isPreparationLegal?: (input: {
      character: Record<string, unknown>;
      powerRef: PackScopedRef;
      preparedPowerRefs?: PackScopedRef[];
      grantedPowerRefs?: PackScopedRef[];
    }) => boolean;
  };
};

function toDirectoryUrl(dir: string) {
  const url = pathToFileURL(dir);
  return url.href.endsWith('/') ? url : new URL(`${url.href}/`);
}

function assertContainedSystemPath(rootDir: string, ...segments: string[]) {
  const rootRealPath = fs.realpathSync(rootDir);
  const absolutePath = path.resolve(rootRealPath, ...segments);
  const lexicalRelativePath = path.relative(rootRealPath, absolutePath);

  if (lexicalRelativePath.startsWith('..') || path.isAbsolute(lexicalRelativePath)) {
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

export function createPersistentToolRegistry(options: PersistentToolRegistryOptions): ToolRegistry {
  const db = createDatabase(options.dataFile);
  assertContainedSystemPath(options.systemsRoot, options.systemId, options.systemVersion);

  runMigrations(db);

  const campaigns = createCampaignRepository(db);
  const characters = createCharacterRepository(db);
  const characterDerivedState = createCharacterDerivedStateRepository(db);
  const encounterEntities = createEncounterEntityRepository(db);
  const ownedItems = createOwnedItemRepository(db);
  const preparedPowers = createPreparedPowerRepository(db);
  const runtimeSubjectResources = createRuntimeSubjectResourceRepository(db);
  const runtimeSubjectEffects = createRuntimeSubjectEffectRepository(db);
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
  const rulesPack = createRulesPackFromModule(system);
  const rulesPackId = rulesPack.id;

  const transaction = <T>(work: () => T) => db.transaction(work)();
  const projectionService = createCharacterStateProjectionService({
    resourceRepo: runtimeSubjectResources,
    effectRepo: runtimeSubjectEffects,
    resources: system.resources,
    effects: system.effects
  });
  const resourceStateService = createResourceStateService({
    resourceRepo: runtimeSubjectResources,
    resources: system.resources.resources
  });
  const effectStateService = createEffectStateService({
    effectRepo: runtimeSubjectEffects,
    effectDefinitions: system.effects.effects
  });
  const getScopedRuntimeCharacter = (characterId: string) => {
    const character = characters.get(characterId);

    if (
      !character ||
      character.campaignId !== options.campaignId ||
      character.systemModuleId !== options.systemId ||
      character.systemModuleVersion !== options.systemVersion
    ) {
      throw new Error(`Character not found: ${characterId}`);
    }

    return character;
  };
  const listGrantedPowerRefs = (owner: { kind: 'character'; id: string }) => {
    const derivedState = advancementDerivedStateService?.get(owner.id);

    if (!derivedState) {
      return [];
    }

    return derivedState.document.outputs.flatMap((output) =>
      output.kind === 'access_ref' ? [output.ref] : []
    );
  };
  const ownedRuntimeCollections = createOwnedRuntimeCollectionsService({
    ownedItems,
    preparedPowers,
    listGrantedPowerRefs,
    validateItemLocation: options.ownedRuntimeCollectionsLookup?.isItemAssignmentLegal
      ? ({ owner, item, location, assignmentKey }) => {
          const character = getScopedRuntimeCharacter(owner.id);
          const nextItem = {
            ...item,
            location,
            ...(location === 'carried'
              ? { assignmentKey: undefined }
              : assignmentKey !== undefined
                ? { assignmentKey }
                : {})
          };

          if (
            !options.ownedRuntimeCollectionsLookup?.isItemAssignmentLegal?.({
              character,
              item: nextItem
            })
          ) {
            throw new Error(
              `Illegal item assignment for ${item.itemRef.kind}:${item.itemRef.id} at ${location}`
            );
          }
        }
      : undefined,
    validatePreparedPower: options.ownedRuntimeCollectionsLookup?.isPreparationLegal
      ? ({ owner, powerRef, grantedPowerRefs, preparedPowerRefs }) => {
          const character = getScopedRuntimeCharacter(owner.id);

          if (
            !options.ownedRuntimeCollectionsLookup?.isPreparationLegal?.({
              character,
              powerRef,
              grantedPowerRefs,
              preparedPowerRefs
            })
          ) {
            throw new Error(`Illegal power preparation: ${powerRef.kind}:${powerRef.id}`);
          }
        }
      : undefined
  });
  const buildRuntimeCollectionsView = (characterId: string) => {
    const owner = { kind: 'character' as const, id: characterId };

    return {
      ownedItems: ownedRuntimeCollections.listOwnedItems(owner).map((item) => ({
        itemRef: item.itemRef,
        location: item.location,
        ...(item.assignmentKey ? { assignmentKey: item.assignmentKey } : {})
      })),
      preparedPowerRefs: ownedRuntimeCollections
        .listPowerState(owner)
        .prepared.map((prepared) => prepared.powerRef)
    };
  };
  const entityInstantiation = createEntityInstantiationService({
    entities: encounterEntities,
    resolveBlueprint: (blueprintRef) => {
      const record = rules.getCompendiumEntry({
        packId: rulesPackId,
        kind: blueprintRef.kind,
        idOrName: blueprintRef.id
      });

      if (!record) {
        throw new Error(`Encounter blueprint not found: ${blueprintRef.kind}:${blueprintRef.id}`);
      }

      return {
        name: record.name,
        summary: [record.summary],
        moduleState:
          record.data && typeof record.data === 'object' && !Array.isArray(record.data)
            ? (record.data as Record<string, unknown>)
            : {}
      };
    },
    seedSubjectState: () => undefined,
    removeCombatantsForSubject: (subject) => {
      const entity = encounterEntities.get(subject.id);

      if (!entity) {
        return [];
      }

      const encounter = cadenceState.getEncounter(entity.encounterId);

      if (!encounter) {
        return [];
      }

      const combatants = cadenceState.listEncounterCombatants(entity.encounterId);
      const removedCombatantIds = combatants
        .filter(
          (combatant) =>
            combatant.subject.kind === subject.kind && combatant.subject.id === subject.id
        )
        .map((combatant) => combatant.combatantId);

      if (removedCombatantIds.length === 0) {
        return [];
      }

      cadenceState.replaceCombatants(
        entity.encounterId,
        combatants.filter((combatant) => !removedCombatantIds.includes(combatant.combatantId))
      );

      for (const combatantId of removedCombatantIds) {
        cadenceState.replaceCombatantSlots(entity.encounterId, combatantId, []);
      }

      if (
        encounter.activeCombatantId &&
        removedCombatantIds.includes(encounter.activeCombatantId)
      ) {
        cadenceState.upsertEncounter({
          ...encounter,
          activeCombatantId: null
        });
      }

      return removedCombatantIds;
    },
    clearResources: (subject) => {
      runtimeSubjectResources.deleteBySubject(subject);
    },
    clearEffects: (subject) => {
      runtimeSubjectEffects.deleteBySubject(subject);
    }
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
    ownedRuntimeCollections,
    ownedRuntimeCollectionsLookup: options.ownedRuntimeCollectionsLookup
      ? {
          isItemAssignmentLegal: ({ character, item }) =>
            options.ownedRuntimeCollectionsLookup?.isItemAssignmentLegal?.({
              character,
              item
            }) ?? true,
          isPreparationLegal: ({ character, powerRef }) =>
            options.ownedRuntimeCollectionsLookup?.isPreparationLegal?.({
              character,
              powerRef
            }) ?? true
        }
      : undefined,
    system
  });
  const runtimeToolAdapter = createRuntimeToolAdapter({
    campaignId: options.campaignId,
    entityInstantiation,
    effectRepo: runtimeSubjectEffects,
    effectStateService,
    eventLog,
    getEventMetadata: () => readTurnContextMetadata(options.turnContextFile),
    refreshCharacterProjection: ({ characterId }) =>
      characterService.refreshCharacterProjection({
        campaignId: options.campaignId,
        characterId,
        trigger: 'runtime_collection_mutated'
      }),
    resourceRepo: runtimeSubjectResources,
    resourceStateService,
    recoveryService,
    sessionId: options.sessionId,
    systemModuleId: options.systemId,
    systemModuleVersion: options.systemVersion,
    characters,
    ownedRuntimeCollections,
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
    effectService: {
      evaluateEffectExpiry: ({ subject, context }) =>
        subject.kind === 'character'
          ? effectStateService.evaluateEffectExpiry({
              characterId: subject.id,
              context
            })
          : {
              expiringEffectIds: [],
              durationUpdates: []
            },
      expireEffects: (input) => effectStateService.expireEffects(input)
    },
    recoveryService: {
      applyRecovery: ({ subject, recoveryId, context, reasonCode }) => {
        if (subject.kind !== 'character') {
          return undefined;
        }

        return recoveryService.applyRecovery({
          characterId: subject.id,
          recoveryId,
          context,
          reasonCode
        });
      }
    },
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
    getSubject: (subject) => {
      if (subject.kind === 'character') {
        return getScopedResolutionCharacter(subject.id);
      }

      const entity = encounterEntities.get(subject.id);

      if (!entity || entity.status !== 'active') {
        return null;
      }

      return {
        moduleSheet: entity.moduleState,
        derivedCache: {}
      };
    }
  });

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
        runtimeCollections: buildRuntimeCollectionsView(character.id),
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

  const saveCheckpoint = (label: string) =>
    promiseTry(() => {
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
    });

  const toolContext: ToolContext = {
    campaignId: options.campaignId,
    sessionId: options.sessionId,
    systemModuleId: options.systemId,
    systemModuleVersion: options.systemVersion,
    rulesPackId,
    turnContextAvailable: options.turnContextFile !== undefined,
    transaction,
    eventLog,
    getEventMetadata: () => readTurnContextMetadata(options.turnContextFile),
    characters,
    resourceRepo: runtimeSubjectResources,
    effectRepo: runtimeSubjectEffects,
    resourceStateService,
    effectStateService,
    recoveryService,
    ownedRuntimeCollections,
    entityInstantiation,
    refreshCharacterProjection: ({ characterId }) =>
      characterService.refreshCharacterProjection({
        campaignId: options.campaignId,
        characterId,
        trigger: 'runtime_collection_mutated'
      }),
    explanations,
    pendingNarrativeInfluences,
    narrativeStateService,
    rules,
    sessions,
    checkpoints: checkpointService,
    saveCheckpoint,
    listScopedCharacterSummaries,
    characterService,
    cadenceService,
    resolutionService
  };

  const legacyRegistry = createLegacyToolRegistry({
    lookupRule: (query) =>
      promiseTry(() => {
        const hits = rules.search(query, { packId: rulesPackId }).slice(0, 5);

        eventLog.append(options.sessionId, 'rules_lookup', { query });

        return hits;
      }),
    getCompendiumEntry: (input) =>
      promiseTry(() =>
        rules.getCompendiumEntry({
          packId: rulesPackId,
          kind: input.kind,
          idOrName: input.idOrName
        })
      ),
    searchCompendium: (input) =>
      promiseTry(() =>
        rules.searchCompendium({
          packId: rulesPackId,
          kind: input.kind,
          query: input.query,
          filters: input.filters
        })
      ),
    getRelatedCompendium: (input) =>
      promiseTry(() =>
        rules.getRelated({
          packId: rulesPackId,
          ref: input.ref,
          direction: input.direction,
          relationshipKinds: input.relationshipKinds,
          targetKinds: input.targetKinds,
          limit: input.limit
        })
      ),
    buildPlayRulesBundle: (input) =>
      promiseTry(() =>
        rules.buildPlayBundle({
          packId: rulesPackId,
          recipeId: input.recipeId,
          focusRefs: input.focusRefs
        })
      ),
    loadScene: () =>
      promiseTry(() => sessions.getSceneState(options.sessionId) ?? DEFAULT_SCENE_STATE),
    saveScene: (input) =>
      promiseTry(() => {
        const current = sessions.getSceneState(options.sessionId) ?? DEFAULT_SCENE_STATE;
        const next = coerceSceneState(input as Record<string, unknown>, current);

        sessions.setSceneState(options.sessionId, next);
        eventLog.append(options.sessionId, 'scene_updated', next);

        return { ok: true, scene: next };
      }),
    saveCheckpoint,
    loadCheckpoint: (checkpointId) => promiseTry(() => checkpointService.load(checkpointId)),
    listCharacters: () => promiseTry(() => listScopedCharacterSummaries()),
    exportCharacter: ({ characterId }) =>
      promiseTry(() => {
        assertScopedCharacter(characterId);
        return characterService.exportCharacter({
          campaignId: options.campaignId,
          characterId
        });
      }),
    reloadCharacter: ({ characterId }) =>
      promiseTry(() => {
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
      }),
    getCadenceState: () => promiseTry(() => cadenceService.getCadenceState()),
    executeCadence: async (command) => cadenceService.execute(command),
    ...runtimeToolAdapter.handlers,
    ...narrativeToolAdapter.handlers,
    resolveCheck: (input) =>
      promiseTry(() => {
        const result = resolutionService.resolveCheck(input);
        eventLog.append(
          options.sessionId,
          'resolution_resolved',
          result,
          resolutionEventVisibility(result)
        );
        return result;
      }),
    resolveSave: (input) =>
      promiseTry(() => {
        const result = resolutionService.resolveSave(input);
        eventLog.append(
          options.sessionId,
          'resolution_resolved',
          result,
          resolutionEventVisibility(result)
        );
        return result;
      }),
    resolveAttack: (input) =>
      promiseTry(() => {
        const result = resolutionService.resolveAttack(input);
        eventLog.append(
          options.sessionId,
          'resolution_resolved',
          result,
          resolutionEventVisibility(result)
        );
        return result;
      }),
    resolveContest: (input) =>
      promiseTry(() => {
        const result = resolutionService.resolveContest(input);
        eventLog.append(
          options.sessionId,
          'resolution_resolved',
          result,
          resolutionEventVisibility(result)
        );
        return result;
      })
  });

  return bridgeToolRegistries(createToolRegistry(toolContext), legacyRegistry);
}
