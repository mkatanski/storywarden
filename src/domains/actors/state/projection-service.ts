import { getPointer } from '#shared/json-pointer.js';
import type { RuntimeCharacter } from '../characters/types.js';
import type { RuntimeSubjectEffectRepository } from './runtime-subject-effect-repository.js';
import type {
  RuntimeSubjectResourceRepository,
  RuntimeSubjectResourceStateRow
} from './runtime-subject-resource-repository.js';
import type { RuntimeSubjectRef } from '../runtime-subject.js';
import type { EffectsDocument, ResourceNumericSource, ResourcesDocument } from './types.js';

export type CharacterStateReconciliation = {
  trigger: 'created' | 'imported' | 'reloaded' | 'startup' | 'runtime_collection_mutated';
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
    fromVisibility: RuntimeSubjectResourceStateRow['visibility'];
    toVisibility: RuntimeSubjectResourceStateRow['visibility'];
  }>;
};

/** Input of `CharacterStateProjectionService.reconcileCharacterState`. */
export type ReconcileCharacterStateInput = {
  character: RuntimeCharacter;
  trigger: CharacterStateReconciliation['trigger'];
};

export type CharacterStateProjectionServiceDeps = {
  resourceRepo: Pick<RuntimeSubjectResourceRepository, 'listBySubject' | 'upsert'>;
  effectRepo: Pick<RuntimeSubjectEffectRepository, 'listActiveBySubject'>;
  resources: ResourcesDocument;
  effects: EffectsDocument;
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

function buildCharacterSubject(characterId: string): RuntimeSubjectRef {
  return {
    kind: 'character',
    id: characterId
  };
}

function buildResourceMap(rows: RuntimeSubjectResourceStateRow[]) {
  return new Map(rows.map((row) => [row.resourceId, row] as const));
}

/**
 * Brings a character's runtime resources in line with the campaign's resource definitions and the
 * character's sheet: missing resources are initialized, and existing ones take the current maximum
 * and visibility, with the current value clamped to the maximum.
 */
export class CharacterStateProjectionService {
  private readonly resourceIds: Set<string>;
  private readonly effectIds: Set<string>;

  constructor(private readonly deps: CharacterStateProjectionServiceDeps) {
    this.resourceIds = new Set(deps.resources.resources.map((entry) => entry.id));
    this.effectIds = new Set(deps.effects.effects.map((entry) => entry.id));
  }

  reconcileCharacterState(input: ReconcileCharacterStateInput): CharacterStateReconciliation {
    const subject = buildCharacterSubject(input.character.id);

    this.validateLiveRuntimeState(subject);

    const existingResources = buildResourceMap(this.deps.resourceRepo.listBySubject(subject));
    const initializedResources: string[] = [];
    const clampedResources: CharacterStateReconciliation['clampedResources'] = [];
    const maxValueChangedResources: CharacterStateReconciliation['maxValueChangedResources'] = [];
    const visibilityChangedResources: CharacterStateReconciliation['visibilityChangedResources'] =
      [];

    for (const definition of this.deps.resources.resources) {
      const existing = existingResources.get(definition.id);
      const maxValue = resolveNumericSource(definition.maxValue, input.character);

      if (!existing) {
        const initialValue = Math.min(
          resolveNumericSource(definition.initialValue, input.character),
          maxValue
        );

        this.deps.resourceRepo.upsert({
          subject,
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

      this.deps.resourceRepo.upsert({
        subject: existing.subject,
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
      trigger: input.trigger,
      initializedResources,
      clampedResources,
      maxValueChangedResources,
      visibilityChangedResources
    };
  }

  /** Throws when the subject has resource rows or active effects the definitions no longer know. */
  private validateLiveRuntimeState(subject: RuntimeSubjectRef): void {
    const orphanedResources = this.deps.resourceRepo
      .listBySubject(subject)
      .filter((entry) => !this.resourceIds.has(entry.resourceId));

    if (orphanedResources.length > 0) {
      throw new Error(
        `Cannot reconcile runtime resources without definitions: ${orphanedResources
          .map((entry) => entry.resourceId)
          .join(', ')}`
      );
    }

    const orphanedEffects = this.deps.effectRepo
      .listActiveBySubject(subject)
      .filter((entry) => !this.effectIds.has(entry.effectId));

    if (orphanedEffects.length > 0) {
      throw new Error(
        `Cannot reconcile active effects without definitions: ${orphanedEffects
          .map((entry) => entry.effectId)
          .join(', ')}`
      );
    }
  }
}

/** Migration wrapper for SW-65: composition and tests still call it. Removed with the other `createX` wrappers. */
export function createCharacterStateProjectionService(
  deps: CharacterStateProjectionServiceDeps
): CharacterStateProjectionService {
  return new CharacterStateProjectionService(deps);
}
