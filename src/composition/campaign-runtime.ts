import {
  type AdvancementDerivedStateProviderRegistry,
  AdvancementDerivedStateService,
  EffectStateService,
  CharacterStateProjectionService,
  RecoveryStateService,
  ResourceStateService,
  CharacterCreationService,
  CharacterService,
  createCharacterSchemaValidator,
  loadCharacterCreationConfig,
  EntityInstantiationService,
  OwnedRuntimeCollectionsService,
  type OwnedItemInstance
} from '#domains/actors/index.js';
import {
  type PackScopedRef,
  type RulesPack,
  createRulesPackFromModule
} from '#domains/rules/index.js';
import type { LoadedSystemModule } from '#domains/game-system/index.js';
import {
  NarrativeContextService,
  NarrativeRefResolver,
  NarrativeStateService
} from '#domains/narrative/index.js';
import { ResolutionService } from '#domains/resolution/index.js';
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
  /** The registry the derived-state service resolves the system's advancement provider in. */
  advancementProviders: AdvancementDerivedStateProviderRegistry;
  advancementDerivedStateLookup?: Record<string, unknown>;
  ownedRuntimeCollectionsLookup?: OwnedRuntimeCollectionsLookup;
  generateCharacterSuggestion?: (input: { seedPrompt: string }) => Promise<{
    narrative?: Record<string, unknown>;
    stepPrompt?: string;
    suggestedStepId?: string;
  }>;
};

/** Everything bound to one campaign and its pinned system module; see `createCampaignRuntime`. */
export type CampaignRuntime = {
  storage: Storage;
  campaign: CampaignRuntimeInput['campaign'];
  system: LoadedSystemModule;
  advancementDerivedStateLookup: Record<string, unknown> | undefined;
  characterScope: CharacterScope;
  rulesPack: RulesPack;
  advancementDerivedStateService: AdvancementDerivedStateService | undefined;
  projectionService: CharacterStateProjectionService;
  resourceStateService: ResourceStateService;
  effectStateService: EffectStateService;
  recoveryService: RecoveryStateService;
  ownedRuntimeCollections: OwnedRuntimeCollectionsService;
  entityInstantiation: EntityInstantiationService;
  characterService: CharacterService;
  creationService: CharacterCreationService;
  narrativeStateService: NarrativeStateService;
  narrativeContextService: NarrativeContextService;
  resolutionService: ResolutionService;
};

type CharacterState = ReturnType<typeof buildCharacterState>;
type OwnedRuntimeCollections = ReturnType<typeof buildOwnedRuntimeCollections>;

function buildCharacterState(
  storage: Storage,
  system: LoadedSystemModule,
  advancementProviders: AdvancementDerivedStateProviderRegistry
) {
  const { characterDerivedState, runtimeSubjectResources, runtimeSubjectEffects } = storage.repos;
  const advancementDerivedStateService = system.advancementDerivedActorState
    ? new AdvancementDerivedStateService({
        system,
        repo: characterDerivedState,
        providers: advancementProviders
      })
    : undefined;
  const projectionService = new CharacterStateProjectionService({
    resourceRepo: runtimeSubjectResources,
    effectRepo: runtimeSubjectEffects,
    resources: system.resources,
    effects: system.effects
  });
  const resourceStateService = new ResourceStateService(
    runtimeSubjectResources,
    system.resources.resources
  );
  const effectStateService = new EffectStateService(runtimeSubjectEffects, system.effects.effects);
  const recoveryService = new RecoveryStateService({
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

  return new OwnedRuntimeCollectionsService({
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

  return new EntityInstantiationService({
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
  const validator = createCharacterSchemaValidator(input.system.character.schemaPath);
  const characterService = new CharacterService({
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
    system: input.system,
    validator
  });
  const creationService = new CharacterCreationService(
    loadCharacterCreationConfig(input.system.character.creationPath),
    validator,
    input.generateCharacterSuggestion ?? (() => Promise.resolve({}))
  );

  return { characterService, creationService };
}

function buildNarrative(storage: Storage, campaignId: string, system: LoadedSystemModule) {
  const { campaigns, characters, narrativeRefs, relationships } = storage.repos;
  const { narrativeConsequences, narrativeThreads } = storage.repos;
  const narrativeStateService = new NarrativeStateService({
    campaignId,
    definitions: system.narrative?.definitions,
    resolver: new NarrativeRefResolver({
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
  const narrativeContextService = new NarrativeContextService({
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
  return new ResolutionService(system.resolution?.profiles ?? [], (subject) => {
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
  });
}

/**
 * Everything that needs only a campaign and its pinned system module. Onboarding uses this level
 * directly, before the campaign has a session. Construction writes nothing and indexes nothing.
 */
export function createCampaignRuntime(
  storage: Storage,
  input: CampaignRuntimeInput
): CampaignRuntime {
  const { campaign, system } = input;
  const characterScope = createCharacterScope({
    characters: storage.repos.characters,
    campaignId: campaign.id,
    systemModuleId: campaign.systemModuleId,
    systemModuleVersion: campaign.systemModuleVersion
  });
  const rulesPack = createRulesPackFromModule(system);
  const characterState = buildCharacterState(storage, system, input.advancementProviders);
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
