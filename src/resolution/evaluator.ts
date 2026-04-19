import { getPointer } from '../characters/json-pointer.js';
import type { ResolutionModifier, SummedValue } from './types.js';

type RuntimeResolutionCharacter = {
  moduleSheet: Record<string, unknown>;
  derivedCache: Record<string, unknown>;
};

type EvaluationContext = {
  actor: RuntimeResolutionCharacter;
  opponent: RuntimeResolutionCharacter | null;
};

function resolvePointerValue(
  source: 'module_sheet' | 'derived_cache',
  scope: 'actor' | 'opponent',
  path: string,
  context: EvaluationContext
) {
  const character = scope === 'actor' ? context.actor : context.opponent;

  if (!character) {
    return undefined;
  }

  return getPointer(
    source === 'module_sheet' ? character.moduleSheet : character.derivedCache,
    path
  );
}

export function evaluateSummedValue(input: SummedValue, context: EvaluationContext) {
  const modifiers: ResolutionModifier[] = [];

  for (const term of input.terms) {
    if (term.source === 'constant') {
      modifiers.push({
        label: term.label,
        value: term.value,
        source: 'profile'
      });
      continue;
    }

    const value = resolvePointerValue(term.source, term.scope, term.path, context);
    const numericValue = value === undefined ? term.default : value;

    if (typeof numericValue !== 'number' || Number.isNaN(numericValue)) {
      throw new Error(`Resolution term "${term.label}" did not resolve to a number`);
    }

    modifiers.push({
      label: term.label,
      value: numericValue,
      source: term.source
    });
  }

  return {
    total: modifiers.reduce((sum, modifier) => sum + modifier.value, 0),
    modifiers
  };
}
