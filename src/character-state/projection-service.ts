import { getPointer } from '../characters/json-pointer.js';
import type { RuntimeCharacter } from '../characters/types.js';
import type {
  EffectsDocument,
  ResourceNumericSource,
  ResourcesDocument
} from './types.js';
import type { CharacterEffectStateRow } from '../db/repositories/character-effect-repository.js';
import type { CharacterResourceStateRow } from '../db/repositories/character-resource-repository.js';

type ResourceRepoLike = {
  get(characterId: string, resourceId: string): CharacterResourceStateRow | null;
  upsert(input: {
    characterId: string;
    resourceId: string;
    currentValue: number;
    maxValue: number;
    visibility: CharacterResourceStateRow['visibility'];
  }): void;
  listByCharacter(characterId: string): CharacterResourceStateRow[];
};

type EffectRepoLike = {
  listActiveByCharacter(characterId: string): CharacterEffectStateRow[];
};

export type CharacterStateReconciliation = {
  trigger: 'created' | 'imported' | 'reloaded' | 'startup';
  initializedResources: string[];
  clampedResources: Array<{
    resourceId: string;
    fromCurrentValue: number;
    toCurrentValue: number;
  }>;
  maxValueChangedResources: Array<{
    resourceId: string;
    fromMaxValue: number;
    toMaxValue: number;
  }>;
  visibilityChangedResources: Array<{
    resourceId: string;
    fromVisibility: CharacterResourceStateRow['visibility'];
    toVisibility: CharacterResourceStateRow['visibility'];
  }>;
};

export type CharacterStateProjectionService = {
  reconcileCharacterState(input: {
    character: RuntimeCharacter;
    trigger: CharacterStateReconciliation['trigger'];
  }): CharacterStateReconciliation;
};

function resolveNumericSource(source: ResourceNumericSource, character: RuntimeCharacter) {
  if (source.kind === 'fixed') {
    return source.value;
  }

  const root = source.source === 'module_sheet' ? character.moduleSheet : character.derivedCache;
  const resolved = getPointer(root, source.path);

  if (typeof resolved === 'number' && Number.isInteger(resolved) && resolved >= 0) {
    return resolved;
  }

  return source.default ?? 0;
}

function buildResourceMap(rows: CharacterResourceStateRow[]) {
  return new Map(rows.map((row) => [row.resourceId, row] as const));
}

function validateLiveRuntimeState(input: {
  resourceRepo: ResourceRepoLike;
  effectRepo: EffectRepoLike;
  characterId: string;
  resourceIds: Set<string>;
  effectIds: Set<string>;
}) {
  const orphanedResources = input.resourceRepo
    .listByCharacter(input.characterId)
    .filter((entry) => !input.resourceIds.has(entry.resourceId));

  if (orphanedResources.length > 0) {
    throw new Error(
      `Cannot reconcile runtime resources without definitions: ${orphanedResources
        .map((entry) => entry.resourceId)
        .join(', ')}`
    );
  }

  const orphanedEffects = input.effectRepo
    .listActiveByCharacter(input.characterId)
    .filter((entry) => !input.effectIds.has(entry.effectId));

  if (orphanedEffects.length > 0) {
    throw new Error(
      `Cannot reconcile active effects without definitions: ${orphanedEffects
        .map((entry) => entry.effectId)
        .join(', ')}`
    );
  }
}

export function createCharacterStateProjectionService(input: {
  resourceRepo: ResourceRepoLike;
  effectRepo: EffectRepoLike;
  resources: ResourcesDocument;
  effects: EffectsDocument;
}): CharacterStateProjectionService {
  const resourceIds = new Set(input.resources.resources.map((entry) => entry.id));
  const effectIds = new Set(input.effects.effects.map((entry) => entry.id));

  return {
    reconcileCharacterState(inputValue) {
      validateLiveRuntimeState({
        resourceRepo: input.resourceRepo,
        effectRepo: input.effectRepo,
        characterId: inputValue.character.id,
        resourceIds,
        effectIds
      });

      const existingResources = buildResourceMap(
        input.resourceRepo.listByCharacter(inputValue.character.id)
      );
      const initializedResources: string[] = [];
      const clampedResources: CharacterStateReconciliation['clampedResources'] = [];
      const maxValueChangedResources: CharacterStateReconciliation['maxValueChangedResources'] = [];
      const visibilityChangedResources: CharacterStateReconciliation['visibilityChangedResources'] =
        [];

      for (const definition of input.resources.resources) {
        const existing = existingResources.get(definition.id);
        const maxValue = resolveNumericSource(definition.maxValue, inputValue.character);

        if (!existing) {
          const initialValue = Math.min(
            resolveNumericSource(definition.initialValue, inputValue.character),
            maxValue
          );

          input.resourceRepo.upsert({
            characterId: inputValue.character.id,
            resourceId: definition.id,
            currentValue: initialValue,
            maxValue,
            visibility: definition.visibility
          });
          initializedResources.push(definition.id);
          continue;
        }

        const nextCurrentValue = Math.min(existing.currentValue, maxValue);
        const nextVisibility = definition.visibility;

        input.resourceRepo.upsert({
          characterId: existing.characterId,
          resourceId: existing.resourceId,
          currentValue: nextCurrentValue,
          maxValue,
          visibility: nextVisibility
        });

        if (nextCurrentValue !== existing.currentValue) {
          clampedResources.push({
            resourceId: existing.resourceId,
            fromCurrentValue: existing.currentValue,
            toCurrentValue: nextCurrentValue
          });
        }

        if (maxValue !== existing.maxValue) {
          maxValueChangedResources.push({
            resourceId: existing.resourceId,
            fromMaxValue: existing.maxValue,
            toMaxValue: maxValue
          });
        }

        if (nextVisibility !== existing.visibility) {
          visibilityChangedResources.push({
            resourceId: existing.resourceId,
            fromVisibility: existing.visibility,
            toVisibility: nextVisibility
          });
        }
      }

      return {
        trigger: inputValue.trigger,
        initializedResources,
        clampedResources,
        maxValueChangedResources,
        visibilityChangedResources
      };
    }
  };
}
