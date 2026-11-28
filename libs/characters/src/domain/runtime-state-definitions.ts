import type {
  EffectDefinition,
  EffectsDocument,
  RecoveryDefinition,
  ResourceDefinition,
  ResourcesDocument
} from './character-state.types';
import { UnknownDefinitionError } from './unknown-definition.error';

/**
 * The resources, effects and recoveries a pinned module defines, by id. Runtime state may only use
 * what the module defines.
 */
export class RuntimeStateDefinitions {
  private readonly resources: Map<string, ResourceDefinition>;
  private readonly effects: Map<string, EffectDefinition>;
  private readonly recoveries: Map<string, RecoveryDefinition>;
  /** Every recovery of the module, in its order, even one whose id a later one reuses. */
  private readonly recoveryList: readonly RecoveryDefinition[];

  private constructor(resources: ResourcesDocument, effects: EffectsDocument) {
    this.recoveryList = resources.recoveries;
    this.resources = new Map(resources.resources.map((entry) => [entry.id, entry] as const));
    this.effects = new Map(effects.effects.map((entry) => [entry.id, entry] as const));
    this.recoveries = new Map(resources.recoveries.map((entry) => [entry.id, entry] as const));
  }

  /** The definitions of a module's resource and effect documents. */
  static of(module: {
    resources: ResourcesDocument;
    effects: EffectsDocument;
  }): RuntimeStateDefinitions {
    return new RuntimeStateDefinitions(module.resources, module.effects);
  }

  /** The resource's definition; `UnknownDefinitionError` when the module has none. */
  resource(resourceId: string): ResourceDefinition {
    const definition = this.resources.get(resourceId);

    if (!definition) {
      throw UnknownDefinitionError.resource(resourceId);
    }

    return definition;
  }

  /** The effect's definition; `UnknownDefinitionError` when the module has none. */
  effect(effectId: string): EffectDefinition {
    const definition = this.effects.get(effectId);

    if (!definition) {
      throw UnknownDefinitionError.effect(effectId);
    }

    return definition;
  }

  /**
   * The recovery's definition; `UnknownDefinitionError` when the module has none. Call
   * `assertRecoveryTargetsKnown` first: a recovery may only change what the module defines.
   */
  recovery(recoveryId: string): RecoveryDefinition {
    const definition = this.recoveries.get(recoveryId);

    if (!definition) {
      throw UnknownDefinitionError.recovery(recoveryId);
    }

    return definition;
  }

  /**
   * Throws `UnknownDefinitionError` for the first resource or effect that a recovery of the module
   * changes and the module does not define, recovery by recovery.
   */
  assertRecoveryTargetsKnown(): void {
    for (const recovery of this.recoveryList) {
      for (const change of recovery.resourceChanges) {
        this.resource(change.resourceId);
      }

      for (const change of recovery.effectChanges) {
        this.effect(change.effectId);
      }
    }
  }
}
