import { Injectable } from '@nestjs/common';
import { getPointer } from '@storywarden/shared/util';
import type { CampaignContext, RuntimeSubjectRef } from '@storywarden/shared/domain';
import type { RuntimeCharacter } from '../../domain/character.types';
import { RuntimeSubjectEffectRepository } from '../ports/runtime-subject-effect.repository';
import { RuntimeSubjectResourceRepository } from '../ports/runtime-subject-resource.repository';
import { CharactersSystemSource } from '../ports/characters-system-source.port';
import type { RuntimeSubjectResourceStateRow } from '../../domain/runtime-subject-state.types';
import type {
  EffectsDocument,
  ResourceNumericSource,
  ResourcesDocument
} from '../../domain/character-state.types';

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
 * Brings a character's runtime resources in line with the resource definitions of the campaign's
 * pinned module and the character's sheet: missing resources are initialized, and existing ones
 * take the current maximum and visibility, with the current value clamped to the maximum.
 */
@Injectable()
export class CharacterStateProjectionService {
  constructor(
    private readonly resourceRepo: RuntimeSubjectResourceRepository,
    private readonly effectRepo: RuntimeSubjectEffectRepository,
    private readonly systems: CharactersSystemSource
  ) {}

  reconcileCharacterState(
    campaign: CampaignContext,
    input: ReconcileCharacterStateInput
  ): CharacterStateReconciliation {
    const { resources, effects } = this.systems.get(campaign.system);
    const subject = buildCharacterSubject(input.character.id);

    this.validateLiveRuntimeState(subject, resources, effects);

    const existingResources = buildResourceMap(this.resourceRepo.listBySubject(subject));
    const initializedResources: string[] = [];
    const clampedResources: CharacterStateReconciliation['clampedResources'] = [];
    const maxValueChangedResources: CharacterStateReconciliation['maxValueChangedResources'] = [];
    const visibilityChangedResources: CharacterStateReconciliation['visibilityChangedResources'] =
      [];

    for (const definition of resources.resources) {
      const existing = existingResources.get(definition.id);
      const maxValue = resolveNumericSource(definition.maxValue, input.character);

      if (!existing) {
        const initialValue = Math.min(
          resolveNumericSource(definition.initialValue, input.character),
          maxValue
        );

        this.resourceRepo.upsert({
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

      this.resourceRepo.upsert({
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
  private validateLiveRuntimeState(
    subject: RuntimeSubjectRef,
    resources: ResourcesDocument,
    effects: EffectsDocument
  ): void {
    const resourceIds = new Set(resources.resources.map((entry) => entry.id));
    const effectIds = new Set(effects.effects.map((entry) => entry.id));
    const orphanedResources = this.resourceRepo
      .listBySubject(subject)
      .filter((entry) => !resourceIds.has(entry.resourceId));

    if (orphanedResources.length > 0) {
      throw new Error(
        `Cannot reconcile runtime resources without definitions: ${orphanedResources
          .map((entry) => entry.resourceId)
          .join(', ')}`
      );
    }

    const orphanedEffects = this.effectRepo
      .listActiveBySubject(subject)
      .filter((entry) => !effectIds.has(entry.effectId));

    if (orphanedEffects.length > 0) {
      throw new Error(
        `Cannot reconcile active effects without definitions: ${orphanedEffects
          .map((entry) => entry.effectId)
          .join(', ')}`
      );
    }
  }
}
