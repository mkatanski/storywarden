import { evaluateSummedValue } from '../evaluator.js';
import type {
  AttackResolutionRequest,
  AttackResolutionResult,
  ResolutionProfile,
  SummedValue
} from '../types.js';
import { resolveAutoClassification, resolveClassification } from './classification.js';
import type { ResolutionLookup } from './lookup.js';
import { resolveParticipantTotal } from './participant.js';

function createAttackTargetValue(
  profile: Extract<ResolutionProfile, { kind: 'attack' }>
): SummedValue {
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

export function resolveAttack(
  lookup: Pick<ResolutionLookup, 'getAttackProfile' | 'getRuntimeSubject'>,
  input: AttackResolutionRequest
): AttackResolutionResult {
  const profile = lookup.getAttackProfile(input.profileId);
  const actor = lookup.getRuntimeSubject(input.actorSubject);
  const opponentSubject = input.opponentSubject ?? null;
  const opponent = opponentSubject ? lookup.getRuntimeSubject(opponentSubject) : null;
  const target =
    input.targetOverride ??
    (() => {
      if (!opponent) {
        throw new Error(
          'Attack resolution requires opponentSubject when targetOverride is not provided'
        );
      }

      const evaluatedTarget = evaluateSummedValue(createAttackTargetValue(profile), {
        actor,
        opponent
      });

      return {
        kind: profile.target.targetKind,
        value: evaluatedTarget.total,
        visibility: input.targetVisibility ?? 'public'
      } as const;
    })();
  const resolved = resolveParticipantTotal(
    actor,
    input.actor,
    profile.modifier,
    undefined,
    opponent
  );
  const classification =
    input.actor.source === 'auto'
      ? resolveAutoClassification(input.requestedClassification)
      : resolveClassification(resolved.total >= target.value, input.requestedClassification);

  return {
    kind: 'attack',
    profileId: profile.id,
    sourceOfResolution: resolved.sourceOfResolution,
    rollVisibility: resolved.rollVisibility,
    classification,
    appliedRollMode: resolved.appliedRollMode,
    reasonCode: resolved.reasonCode,
    actorSubject: input.actorSubject,
    opponentSubject: opponentSubject ?? undefined,
    rolls: resolved.rolls,
    modifiers: resolved.modifiers,
    total: resolved.total,
    target,
    specialFlags: resolved.specialFlags
  };
}
