import { getPointer } from '@storywarden/shared/util';
import type { CheckModifier, CheckSubject, NumericTerm, SummedValue } from './check.types';
import { Modifier } from './value-objects/modifier';
import type { ProfileArguments } from './value-objects/profile-arguments';

/** What a profile's terms are read from: the two sides' sheets, and the request's arguments. */
export type EvaluationContext = {
  actor: CheckSubject;
  opponent: CheckSubject | null;
  /** The arguments that fill the `{name}` placeholders of the term paths. */
  profileArguments: ProfileArguments;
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

  const path = context.profileArguments.fill(term.path);
  const value = resolvePointerValue(term.source, term.scope, path, context);
  const profileArguments = context.profileArguments.toData();

  return Modifier.of(term.label, value === undefined ? term.default : value, term.source, {
    scope: term.scope,
    source: term.source,
    path,
    ...(profileArguments ? { profileArguments } : {})
  });
}

/**
 * Evaluates each term of `input` against the actor's and the opponent's sheets, in order, and sums
 * them; a term's path reads at its placeholders the request's arguments. A term that reads no
 * number fails with `UnresolvedTermError`, which names the filled path and the arguments.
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
