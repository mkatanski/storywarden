import { createAdvancementDerivedStateService } from '#domains/actors/advancement/service.js';
import type { PackScopedRef } from '#domains/rules/types.js';
import { createEffectStateService } from '#domains/actors/state/effect-state-service.js';
import { createCharacterStateProjectionService } from '#domains/actors/state/projection-service.js';
import { createRecoveryService } from '#domains/actors/state/recovery-service.js';
import { createResourceStateService } from '#domains/actors/state/resource-state-service.js';
import { createCharacterCreationService } from '#domains/actors/characters/creation-service.js';
import { createCharacterService } from '#domains/actors/characters/service.js';
import { createEntityInstantiationService } from '#domains/actors/encounter-entities/service.js';
import type { LoadedSystemModule } from '#system-modules/types.js';
import { builtInAdvancementDerivedStateProviders } from '#system-modules/advancement-providers/provider-registry.js';
import { createNarrativeContextService } from '#domains/narrative/context-service.js';
import { createNarrativeRefResolver } from '#domains/narrative/ref-resolver.js';
import { createNarrativeStateService } from '#domains/narrative/service.js';
import { createOwnedRuntimeCollectionsService } from '#domains/actors/owned-collections/service.js';
import type { OwnedItemInstance } from '#domains/actors/owned-collections/types.js';
import { createResolutionService } from '#domains/resolution/service.js';
import { createRulesPackFromModule } from '#domains/rules/rules-pack.js';
import { createCharacterScope, type CharacterScope } from './character-scope.js';
import type { Storage } from './storage.js';

export type OwnedRuntimeCollectionsLookup = {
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

export type CampaignRuntimeInput = {
  campaign: { id: string; systemModuleId: string; systemModuleVersion: string };
  system: LoadedSystemModule;
  advancementDerivedStateLookup?: Record<string, unknown>;
  ownedRuntimeCollectionsLookup?: OwnedRuntimeCollectionsLookup;
  generateCharacterSuggestion?: (input: { seedPrompt: string }) => Promise<{
    narrative?: Record<string, unknown>;
    stepPrompt?: string;
    suggestedStepId?: string;
  }>;
};

type CharacterState = ReturnType<typeof buildCharacterState>;
type OwnedRuntimeCollections = ReturnType<typeof buildOwnedRuntimeCollections>;

function buildCharacterState(storage: Storage, system: LoadedSystemModule) {
  const { characterDerivedState, runtimeSubjectResources, runtimeSubjectEffects } = storage.repos;
  const advancementDerivedStateService = system.advancementDerivedActorState
    ? createAdvancementDerivedStateService({
        system,
        repo: characterDerivedState,
        providers: builtInAdvancementDerivedStateProviders
      })
    : undefined;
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
  const recoveryService = createRecoveryService({
    recoveries: system.resources.recoveries,
    resourceDefinitions: system.resources.resources,
    effectDefinitions: system.effects.effects,
    resourceService: resourceStateService,
    effectService: effectStateService,
    transaction: storage.transaction
  });

  return {
    advancementDerivedStateService,
    projectionService,
    resourceStateService,
    effectStateService,
    recoveryService
  };
}

function buildOwnedRuntimeCollections(
  storage: Storage,
  input: {
    characterScope: CharacterScope;
    advancementDerivedStateService: CharacterState['advancementDerivedStateService'];
    lookup: OwnedRuntimeCollectionsLookup | undefined;
  }
) {
  const { characterScope, advancementDerivedStateService, lookup } = input;
  const listGrantedPowerRefs = (owner: { kind: 'character'; id: string }) => {
    const derivedState = advancementDerivedStateService?.get(owner.id);

    if (!derivedState) {
      return [];
    }

    return derivedState.document.outputs.flatMap((output) =>
      output.kind === 'access_ref' ? [output.ref] : []
    );
  };

  return createOwnedRuntimeCollectionsService({
    ownedItems: storage.repos.ownedItems,
    preparedPowers: storage.repos.preparedPowers,
    listGrantedPowerRefs,
    validateItemLocation: lookup?.isItemAssignmentLegal
      ? ({ owner, item, location, assignmentKey }) => {
          const character = characterScope.require(owner.id);
          const nextItem = {
            ...item,
            location,
            ...(location === 'carried'
              ? { assignmentKey: undefined }
              : assignmentKey !== undefined
                ? { assignmentKey }
                : {})
          };

          if (!lookup.isItemAssignmentLegal?.({ character, item: nextItem })) {
            throw new Error(
              `Illegal item assignment for ${item.itemRef.kind}:${item.itemRef.id} at ${location}`
            );
          }
        }
      : undefined,
    validatePreparedPower: lookup?.isPreparationLegal
      ? ({ owner, powerRef, grantedPowerRefs, preparedPowerRefs }) => {
          const character = characterScope.require(owner.id);

          if (
            !lookup.isPreparationLegal?.({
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
}

function buildEntityInstantiation(storage: Storage, rulesPackId: string) {
  const { encounterEntities, cadenceState, runtimeSubjectResources, runtimeSubjectEffects } =
    storage.repos;

  return createEntityInstantiationService({
    entities: encounterEntities,
    resolveBlueprint: (blueprintRef) => {
      const record = storage.rules.getCompendiumEntry({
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
}

function buildCharacters(
  storage: Storage,
  input: CampaignRuntimeInput & {
    characterState: CharacterState;
    ownedRuntimeCollections: OwnedRuntimeCollections;
  }
) {
  const lookup = input.ownedRuntimeCollectionsLookup;
  const characterService = createCharacterService({
    dataDir: storage.dataDir,
    repo: storage.repos.characters,
    transaction: storage.transaction,
    projectionService: input.characterState.projectionService,
    advancementDerivedStateService: input.characterState.advancementDerivedStateService,
    advancementDerivedStateLookup: input.advancementDerivedStateLookup,
    ownedRuntimeCollections: input.ownedRuntimeCollections,
    ownedRuntimeCollectionsLookup: lookup
      ? {
          isItemAssignmentLegal: ({ character, item }) =>
            lookup.isItemAssignmentLegal?.({ character, item }) ?? true,
          isPreparationLegal: ({ character, powerRef }) =>
            lookup.isPreparationLegal?.({ character, powerRef }) ?? true
        }
      : undefined,
    system: input.system
  });
  const creationService = createCharacterCreationService({
    system: input.system,
    suggest: input.generateCharacterSuggestion ?? (() => Promise.resolve({}))
  });

  return { characterService, creationService };
}

function buildNarrative(storage: Storage, campaignId: string, system: LoadedSystemModule) {
  const { campaigns, characters, narrativeRefs, relationships } = storage.repos;
  const { narrativeConsequences, narrativeThreads } = storage.repos;
  const narrativeStateService = createNarrativeStateService({
    campaignId,
    definitions: system.narrative?.definitions,
    resolver: createNarrativeRefResolver({
      campaignId,
      campaigns,
      characters,
      narrativeRefs
    }),
    refs: narrativeRefs,
    relationships,
    consequences: narrativeConsequences,
    threads: narrativeThreads
  });
  const narrativeContextService = createNarrativeContextService({
    campaignId,
    relationships,
    consequences: narrativeConsequences,
    threads: narrativeThreads
  });

  return { narrativeStateService, narrativeContextService };
}

function buildResolution(
  storage: Storage,
  system: LoadedSystemModule,
  characterScope: CharacterScope
) {
  return createResolutionService({
    profiles: system.resolution?.profiles ?? [],
    getSubject: (subject) => {
      if (subject.kind === 'character') {
        return characterScope.find(subject.id);
      }

      const entity = storage.repos.encounterEntities.get(subject.id);

      if (!entity || entity.status !== 'active') {
        return null;
      }

      return {
        moduleSheet: entity.moduleState,
        derivedCache: {}
      };
    }
  });
}

/**
 * Everything that needs only a campaign and its pinned system module. Onboarding uses this level
 * directly, before the campaign has a session. Construction writes nothing and indexes nothing.
 */
export function createCampaignRuntime(storage: Storage, input: CampaignRuntimeInput) {
  const { campaign, system } = input;
  const characterScope = createCharacterScope({
    characters: storage.repos.characters,
    campaignId: campaign.id,
    systemModuleId: campaign.systemModuleId,
    systemModuleVersion: campaign.systemModuleVersion
  });
  const rulesPack = createRulesPackFromModule(system);
  const characterState = buildCharacterState(storage, system);
  const ownedRuntimeCollections = buildOwnedRuntimeCollections(storage, {
    characterScope,
    advancementDerivedStateService: characterState.advancementDerivedStateService,
    lookup: input.ownedRuntimeCollectionsLookup
  });
  const { characterService, creationService } = buildCharacters(storage, {
    ...input,
    characterState,
    ownedRuntimeCollections
  });

  return {
    storage,
    campaign,
    system,
    advancementDerivedStateLookup: input.advancementDerivedStateLookup,
    characterScope,
    rulesPack,
    ...characterState,
    ownedRuntimeCollections,
    entityInstantiation: buildEntityInstantiation(storage, rulesPack.id),
    characterService,
    creationService,
    ...buildNarrative(storage, campaign.id, system),
    resolutionService: buildResolution(storage, system, characterScope)
  };
}

export type CampaignRuntime = ReturnType<typeof createCampaignRuntime>;
