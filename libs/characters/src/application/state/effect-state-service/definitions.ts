import type { EffectDefinition } from '../../../domain/character-state.types';
import type { RuntimeDuration } from './types';

export function buildDefinitionMap(effectDefinitions: EffectDefinition[]) {
  return new Map(effectDefinitions.map((definition) => [definition.id, definition] as const));
}

export function getEffectDefinition(definitions: Map<string, EffectDefinition>, effectId: string) {
  const definition = definitions.get(effectId);

  if (!definition) {
    throw new Error(`Unknown effect definition: ${effectId}`);
  }

  return definition;
}

/** The starting runtime duration of a freshly applied effect. */
export function buildRuntimeDuration(definition: EffectDefinition['duration']): RuntimeDuration {
  switch (definition.kind) {
    case 'indefinite':
      return { kind: 'indefinite' };
    case 'elapsed_time':
      return {
        kind: 'elapsed_time',
        unit: definition.unit,
        remaining: definition.amount
      };
    case 'step_count':
      return {
        kind: 'step_count',
        counter: definition.counter,
        remaining: definition.amount
      };
    case 'until_recovery':
      return {
        kind: 'until_recovery',
        recoveryId: definition.recoveryId
      };
    default:
      throw new Error('Unknown effect duration definition');
  }
}
