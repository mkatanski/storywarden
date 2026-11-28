import { getPointer } from '@storywarden/shared/util';
import type { CheckModifier, CheckSubject, NumericTerm, SummedValue } from './check.types';
import { Modifier } from './value-objects/modifier';

type EvaluationContext = {
  actor: CheckSubject;
  opponent: CheckSubject | null;
};

function resolvePointerValue(
  source: 'module_sheet' | 'derived_cache',
  scope: 'actor' | 'opponent',
  path: string,
  context: EvaluationContext
) {
  const subject = scope === 'actor' ? context.actor : context.opponent;

  if (!subject) {
    return undefined;
  }

  return getPointer(source === 'module_sheet' ? subject.moduleSheet : subject.derivedCache, path);
}

function termModifier(term: NumericTerm, context: EvaluationContext): Modifier {
  if (term.source === 'constant') {
    return Modifier.of(term.label, term.value, 'profile');
  }

  const value = resolvePointerValue(term.source, term.scope, term.path, context);

  return Modifier.of(term.label, value === undefined ? term.default : value, term.source);
}

/**
 * Evaluates each term of `input` against the actor's and the opponent's sheets, in order, and sums
 * them. A term that reads no number fails with `UnresolvedTermError`.
 */
export function evaluateSummedValue(
  input: SummedValue,
  context: EvaluationContext
): { total: number; modifiers: CheckModifier[] } {
  const modifiers = input.terms.map((term) => termModifier(term, context));

  return {
    total: Modifier.total(modifiers),
    modifiers: modifiers.map((modifier) => modifier.toData())
  };
}
