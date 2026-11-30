import { evaluateSummedValue } from './summed-value-evaluator';
import { resolveParticipantTotal, type ResolvedParticipant } from './participant-resolution';
import type {
  AttackResolutionRequest,
  AttackResolutionResult,
  AttackTarget,
  CheckProfileOf,
  CheckResolutionRequest,
  CheckResolutionResult,
  CheckSubject,
  ContestParticipantRequest,
  ContestResolutionRequest,
  ContestResolutionResult,
  DrawSeed,
  ParticipantRequest,
  RequestedClassification,
  SaveResolutionRequest,
  SaveResolutionResult,
  SummedValue
} from './check.types';
import { InvalidCheckRequestError } from './invalid-check-request.error';
import { CheckOutcome } from './value-objects/check-outcome';
import { CheckVisibility } from './value-objects/check-visibility';
import type { ProfileArguments } from './value-objects/profile-arguments';

/** A contest request whose participants have both passed `assertNoAutomaticParticipant`. */
export type ContestableRequest = ContestResolutionRequest & {
  actor: ContestParticipantRequest;
  opponent: ContestParticipantRequest;
};

function createAttackTargetValue(profile: CheckProfileOf<'attack'>): SummedValue {
  return {
    terms: [
      {
        label: profile.target.label,
        source: profile.target.source,
        scope: profile.target.scope,
        path: profile.target.path,
        default: profile.target.default
      }
    ]
  };
}

/** The arguments a result records, when its profile has parameters. */
function recordedArguments(profileArguments: ProfileArguments) {
  const data = profileArguments.toData();

  return data ? { profileArguments: data } : {};
}

/**
 * The outcome of a participant measured against `targetValue`: an automatic resolution succeeds
 * without measuring.
 */
function outcomeOf(
  participant: ParticipantRequest,
  resolved: ResolvedParticipant,
  targetValue: number,
  requested: RequestedClassification | undefined
): CheckOutcome {
  return participant.source === 'auto'
    ? CheckOutcome.automatic(requested)
    : CheckOutcome.judged(resolved.total >= targetValue, requested);
}

/**
 * Resolves a check of `actor` against the request's difficulty, with `profile`'s modifier read at
 * `profileArguments` and a roll from `drawSeed`.
 */
export function resolveCheck(
  profile: CheckProfileOf<'check'>,
  profileArguments: ProfileArguments,
  actor: CheckSubject,
  request: CheckResolutionRequest,
  drawSeed: DrawSeed
): CheckResolutionResult {
  const resolved = resolveParticipantTotal(
    { actor, opponent: null, profileArguments },
    request.actor,
    profile.modifier,
    profile.passive,
    drawSeed
  );
  const outcome = outcomeOf(
    request.actor,
    resolved,
    request.target.value,
    request.requestedClassification
  );

  return {
    kind: 'check',
    profileId: profile.id,
    ...recordedArguments(profileArguments),
    sourceOfResolution: resolved.sourceOfResolution,
    rollVisibility: resolved.rollVisibility,
    classification: outcome.classification,
    appliedRollMode: resolved.appliedRollMode,
    reasonCode: resolved.reasonCode,
    actorSubject: request.actorSubject,
    rolls: resolved.rolls,
    modifiers: resolved.modifiers,
    total: resolved.total,
    target: request.target,
    specialFlags: resolved.specialFlags
  };
}

/**
 * Resolves a save of `actor` against the request's difficulty, with `profile`'s modifier read at
 * `profileArguments` and a roll from `drawSeed`.
 */
export function resolveSave(
  profile: CheckProfileOf<'save'>,
  profileArguments: ProfileArguments,
  actor: CheckSubject,
  request: SaveResolutionRequest,
  drawSeed: DrawSeed
): SaveResolutionResult {
  const resolved = resolveParticipantTotal(
    { actor, opponent: null, profileArguments },
    request.actor,
    profile.modifier,
    profile.passive,
    drawSeed
  );
  const outcome = outcomeOf(
    request.actor,
    resolved,
    request.target.value,
    request.requestedClassification
  );

  return {
    kind: 'save',
    profileId: profile.id,
    ...recordedArguments(profileArguments),
    sourceOfResolution: resolved.sourceOfResolution,
    rollVisibility: resolved.rollVisibility,
    classification: outcome.classification,
    appliedRollMode: resolved.appliedRollMode,
    reasonCode: resolved.reasonCode,
    actorSubject: request.actorSubject,
    rolls: resolved.rolls,
    modifiers: resolved.modifiers,
    total: resolved.total,
    target: request.target,
    specialFlags: resolved.specialFlags
  };
}

/**
 * The target of an attack: the request's override, or else the value `profile` reads from the
 * opponent's sheet, with the visibility the request asks for.
 */
function attackTarget(
  profile: CheckProfileOf<'attack'>,
  profileArguments: ProfileArguments,
  actor: CheckSubject,
  opponent: CheckSubject | null,
  request: AttackResolutionRequest
): AttackTarget {
  if (request.targetOverride) {
    return request.targetOverride;
  }

  if (!opponent) {
    throw InvalidCheckRequestError.missingAttackTarget();
  }

  const evaluatedTarget = evaluateSummedValue(createAttackTargetValue(profile), {
    actor,
    opponent,
    profileArguments
  });

  return {
    kind: profile.target.targetKind,
    value: evaluatedTarget.total,
    visibility: request.targetVisibility ?? 'public'
  };
}

/**
 * Resolves an attack of `actor` on `opponent` (if the request names one) with `profile`, read at
 * `profileArguments`, and a roll from `drawSeed`.
 */
export function resolveAttack(
  profile: CheckProfileOf<'attack'>,
  profileArguments: ProfileArguments,
  actor: CheckSubject,
  opponent: CheckSubject | null,
  request: AttackResolutionRequest,
  drawSeed: DrawSeed
): AttackResolutionResult {
  const target = attackTarget(profile, profileArguments, actor, opponent, request);
  const resolved = resolveParticipantTotal(
    { actor, opponent, profileArguments },
    request.actor,
    profile.modifier,
    undefined,
    drawSeed
  );
  const outcome = outcomeOf(request.actor, resolved, target.value, request.requestedClassification);

  return {
    kind: 'attack',
    profileId: profile.id,
    ...recordedArguments(profileArguments),
    sourceOfResolution: resolved.sourceOfResolution,
    rollVisibility: resolved.rollVisibility,
    classification: outcome.classification,
    appliedRollMode: resolved.appliedRollMode,
    reasonCode: resolved.reasonCode,
    actorSubject: request.actorSubject,
    // A request built outside the typed tool path may carry null; the result leaves it out.
    opponentSubject: request.opponentSubject ?? undefined,
    rolls: resolved.rolls,
    modifiers: resolved.modifiers,
    total: resolved.total,
    target,
    specialFlags: resolved.specialFlags
  };
}

/**
 * Refuses a contest in which either side would succeed automatically. It runs before the
 * contest's subjects are looked up, so this error wins over a missing subject.
 */
export function assertNoAutomaticParticipant(
  request: ContestResolutionRequest
): asserts request is ContestableRequest {
  if (request.actor.source === 'auto' || request.opponent.source === 'auto') {
    throw InvalidCheckRequestError.automaticContest();
  }
}

/**
 * Resolves a contest of `actor` against `opponent` with `profile`, read at `profileArguments`: the
 * actor wins with the higher total, and a tie goes to the side the profile names. The result is
 * hidden when either roll is. A side that rolls draws its seed from `drawSeed`, the actor before
 * the opponent.
 */
export function resolveContest(
  profile: CheckProfileOf<'contest'>,
  profileArguments: ProfileArguments,
  actor: CheckSubject,
  opponent: CheckSubject,
  request: ContestableRequest,
  drawSeed: DrawSeed
): ContestResolutionResult {
  const subjects = { actor, opponent, profileArguments };
  const actorResolved = resolveParticipantTotal(
    subjects,
    request.actor,
    profile.actorModifier,
    profile.actorPassive,
    drawSeed
  );
  const opponentResolved = resolveParticipantTotal(
    subjects,
    request.opponent,
    profile.opponentModifier,
    profile.opponentPassive,
    drawSeed
  );
  const rollVisibility = CheckVisibility.of(actorResolved.rollVisibility).and(
    CheckVisibility.of(opponentResolved.rollVisibility)
  );
  const actorWins =
    actorResolved.total > opponentResolved.total ||
    (actorResolved.total === opponentResolved.total && profile.ties === 'actor_wins');

  return {
    kind: 'contest',
    profileId: profile.id,
    ...recordedArguments(profileArguments),
    sourceOfResolution: actorResolved.sourceOfResolution,
    rollVisibility: rollVisibility.level,
    classification: CheckOutcome.judged(actorWins, request.requestedClassification).classification,
    appliedRollMode: actorResolved.appliedRollMode,
    reasonCode: actorResolved.reasonCode,
    actorSubject: request.actorSubject,
    opponentSubject: request.opponentSubject,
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
