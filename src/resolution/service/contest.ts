import type {
  ContestResolutionRequest,
  ContestResolutionResult,
  ResolutionVisibility
} from '../types.js';
import { resolveClassification } from './classification.js';
import type { ResolutionLookup } from './lookup.js';
import { resolveParticipantTotal } from './participant.js';

/** A contest is hidden when either side's roll is hidden. */
function combineVisibilities(
  left: ResolutionVisibility,
  right: ResolutionVisibility
): ResolutionVisibility {
  return left === 'hidden' || right === 'hidden' ? 'hidden' : 'public';
}

export function resolveContest(
  lookup: Pick<ResolutionLookup, 'getContestProfile' | 'getRuntimeSubject'>,
  input: ContestResolutionRequest
): ContestResolutionResult {
  const profile = lookup.getContestProfile(input.profileId);
  if (input.actor.source === 'auto' || input.opponent.source === 'auto') {
    throw new Error('Auto resolution is not supported for contests');
  }
  const actor = lookup.getRuntimeSubject(input.actorSubject);
  const opponent = lookup.getRuntimeSubject(input.opponentSubject);
  const actorResolved = resolveParticipantTotal(
    actor,
    input.actor,
    profile.actorModifier,
    profile.actorPassive,
    opponent,
    { allowAuto: false }
  );
  const opponentResolved = resolveParticipantTotal(
    actor,
    input.opponent,
    profile.opponentModifier,
    profile.opponentPassive,
    opponent,
    { allowAuto: false }
  );
  const aggregateVisibility = combineVisibilities(
    actorResolved.rollVisibility,
    opponentResolved.rollVisibility
  );
  const actorWins =
    actorResolved.total > opponentResolved.total ||
    (actorResolved.total === opponentResolved.total && profile.ties === 'actor_wins');

  return {
    kind: 'contest',
    profileId: profile.id,
    sourceOfResolution: actorResolved.sourceOfResolution,
    rollVisibility: aggregateVisibility,
    classification: resolveClassification(actorWins, input.requestedClassification),
    appliedRollMode: actorResolved.appliedRollMode,
    reasonCode: actorResolved.reasonCode,
    actorSubject: input.actorSubject,
    opponentSubject: input.opponentSubject,
    rolls: [...actorResolved.rolls, ...opponentResolved.rolls],
    modifiers: actorResolved.modifiers,
    opponentModifiers: opponentResolved.modifiers,
    total: actorResolved.total,
    target: {
      kind: 'opposed_total',
      participant: 'opponent',
      value: opponentResolved.total,
      visibility: opponentResolved.rollVisibility
    },
    specialFlags: [...actorResolved.specialFlags, ...opponentResolved.specialFlags]
  };
}
