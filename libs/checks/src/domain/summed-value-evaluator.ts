import { getPointer } from '@storywarden/shared/util';
import type { CheckModifier, SummedValue } from './check.types';

type CheckCharacter = {
  moduleSheet: Record<string, unknown>;
  derivedCache: Record<string, unknown>;
};

type EvaluationContext = {
  actor: CheckCharacter;
  opponent: CheckCharacter | null;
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
  const modifiers: CheckModifier[] = [];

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
