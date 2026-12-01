import { getPointer } from '@storywarden/shared/util';
import type {
  EffectsDocument,
  ResourceNumericSource,
  ResourcesDocument
} from './character-state.types';
import type { CharacterSheetView, ResourceReconciliation } from './runtime-subject-state.types';
import type { SubjectResource, SubjectResourceState } from './subject-resource';
import { UnreconcilableStateError } from './unreconcilable-state.error';

// How a reconciliation brings a subject's resources in line with the pinned module and its sheet.
// `RuntimeSubjectState.reconcile` applies what these work out to a character's resources, and
// `RuntimeSubjectState.initializeResources` to a new encounter entity's.

/**
 * The value a resource definition's initial or maximum value names: a fixed number, or a
 * non-negative whole number the character's module sheet or derived cache holds at a pointer, with
 * the source's default (or zero) when it holds anything else.
 */
export function resolveResourceValue(
  source: ResourceNumericSource,
  sheet: CharacterSheetView
): number {
  if (source.kind === 'fixed') {
    return source.value;
  }

  const root = source.source === 'module_sheet' ? sheet.moduleSheet : sheet.derivedCache;
  const resolved = getPointer(root, source.path);

  if (typeof resolved === 'number' && Number.isInteger(resolved) && resolved >= 0) {
    return resolved;
  }

  return source.default ?? 0;
}

/**
 * Throws `UnreconcilableStateError` when the state holds resources, then active effects, that the
 * module does not define.
 */
export function assertReconcilable(
  definitions: { resources: ResourcesDocument; effects: EffectsDocument },
  resourceIds: readonly string[],
  activeEffectIds: readonly string[]
): void {
  const definedResources = new Set(definitions.resources.resources.map((entry) => entry.id));
  const definedEffects = new Set(definitions.effects.effects.map((entry) => entry.id));
  const orphanedResources = resourceIds.filter((id) => !definedResources.has(id));

  if (orphanedResources.length > 0) {
    throw UnreconcilableStateError.orphanedResources(orphanedResources);
  }

  const orphanedEffects = activeEffectIds.filter((id) => !definedEffects.has(id));

  if (orphanedEffects.length > 0) {
    throw UnreconcilableStateError.orphanedEffects(orphanedEffects);
  }
}

/**
 * Every defined resource as the reconciliation leaves it, in definition order, and what it changed.
 * A missing resource starts at its initial value, at most its maximum; an existing one takes the
 * definition's maximum and visibility, its value clamped to the maximum.
 */
export function planReconciliation(
  definitions: ResourcesDocument,
  existing: ReadonlyMap<string, SubjectResource>,
  sheet: CharacterSheetView
): { pools: SubjectResourceState[]; changes: ResourceReconciliation } {
  const pools: SubjectResourceState[] = [];
  const changes: ResourceReconciliation = {
    initializedResources: [],
    clampedResources: [],
    maxValueChangedResources: [],
    visibilityChangedResources: []
  };

  for (const definition of definitions.resources) {
    const resource = existing.get(definition.id);
    const maxValue = resolveResourceValue(definition.maxValue, sheet);

    if (!resource) {
      pools.push({
        resourceId: definition.id,
        currentValue: Math.min(resolveResourceValue(definition.initialValue, sheet), maxValue),
        maxValue,
        visibility: definition.visibility
      });
      changes.initializedResources.push(definition.id);
      continue;
    }

    const { currentValue: fromCurrentValue, maxValue: fromMaxValue } = resource.pool;
    const currentValue = Math.min(fromCurrentValue, maxValue);

    pools.push({
      resourceId: resource.id,
      currentValue,
      maxValue,
      visibility: definition.visibility
    });

    if (currentValue !== fromCurrentValue) {
      changes.clampedResources.push({
        resourceId: resource.id,
        fromCurrentValue,
        toCurrentValue: currentValue
      });
    }

    if (maxValue !== fromMaxValue) {
      changes.maxValueChangedResources.push({
        resourceId: resource.id,
        fromMaxValue,
        toMaxValue: maxValue
      });
    }

    if (definition.visibility !== resource.visibility) {
      changes.visibilityChangedResources.push({
        resourceId: resource.id,
        fromVisibility: resource.visibility,
        toVisibility: definition.visibility
      });
    }
  }

  return { pools, changes };
}
