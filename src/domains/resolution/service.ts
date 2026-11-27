import { evaluateSummedValue } from './evaluator.js';
import { resolveAutoClassification, resolveClassification } from './service/classification.js';
import { ResolutionLookup, type ResolutionSubjectFinder } from './service/lookup.js';
import { resolveParticipantTotal } from './service/participant.js';
import type {
  AttackResolutionRequest,
  AttackResolutionResult,
  CheckResolutionRequest,
  CheckResolutionResult,
  ContestResolutionRequest,
  ContestResolutionResult,
  ResolutionProfile,
  ResolutionVisibility,
  SaveResolutionRequest,
  SaveResolutionResult,
  SummedValue
} from './types.js';

/** Migration wrapper for SW-65: the input of `createResolutionService`. Removed with it. */
export type ResolutionServiceOptions = {
  profiles: ResolutionProfile[];
  getSubject: ResolutionSubjectFinder;
};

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

/** A contest is hidden when either side's roll is hidden. */
function combineVisibilities(
  left: ResolutionVisibility,
  right: ResolutionVisibility
): ResolutionVisibility {
  return left === 'hidden' || right === 'hidden' ? 'hidden' : 'public';
}

/**
 * Resolves checks, saves, attacks and contests against the campaign's resolution profiles. Each
 * participant is rolled from its own seed, so the same request always gives the same result.
 */
export class ResolutionService {
  private readonly lookup: ResolutionLookup;

  constructor(profiles: ResolutionProfile[], getSubject: ResolutionSubjectFinder) {
    this.lookup = new ResolutionLookup(profiles, getSubject);
  }

  resolveCheck(input: CheckResolutionRequest): CheckResolutionResult {
    const profile = this.lookup.getCheckProfile(input.profileId);
    const actor = this.lookup.getRuntimeSubject(input.actorSubject);
    const resolved = resolveParticipantTotal(
      actor,
      input.actor,
      profile.modifier,
      profile.passive,
      null
    );
    const classification =
      input.actor.source === 'auto'
        ? resolveAutoClassification(input.requestedClassification)
        : resolveClassification(
            resolved.total >= input.target.value,
            input.requestedClassification
          );

    return {
      kind: 'check',
      profileId: profile.id,
      sourceOfResolution: resolved.sourceOfResolution,
      rollVisibility: resolved.rollVisibility,
      classification,
      appliedRollMode: resolved.appliedRollMode,
      reasonCode: resolved.reasonCode,
      actorSubject: input.actorSubject,
      rolls: resolved.rolls,
      modifiers: resolved.modifiers,
      total: resolved.total,
      target: input.target,
      specialFlags: resolved.specialFlags
    };
  }

  resolveSave(input: SaveResolutionRequest): SaveResolutionResult {
    const profile = this.lookup.getSaveProfile(input.profileId);
    const actor = this.lookup.getRuntimeSubject(input.actorSubject);
    const resolved = resolveParticipantTotal(
      actor,
      input.actor,
      profile.modifier,
      profile.passive,
      null
    );
    const classification =
      input.actor.source === 'auto'
        ? resolveAutoClassification(input.requestedClassification)
        : resolveClassification(
            resolved.total >= input.target.value,
            input.requestedClassification
          );

    return {
      kind: 'save',
      profileId: profile.id,
      sourceOfResolution: resolved.sourceOfResolution,
      rollVisibility: resolved.rollVisibility,
      classification,
      appliedRollMode: resolved.appliedRollMode,
      reasonCode: resolved.reasonCode,
      actorSubject: input.actorSubject,
      rolls: resolved.rolls,
      modifiers: resolved.modifiers,
      total: resolved.total,
      target: input.target,
      specialFlags: resolved.specialFlags
    };
  }

  resolveAttack(input: AttackResolutionRequest): AttackResolutionResult {
    const profile = this.lookup.getAttackProfile(input.profileId);
    const actor = this.lookup.getRuntimeSubject(input.actorSubject);
    const opponentSubject = input.opponentSubject ?? null;
    const opponent = opponentSubject ? this.lookup.getRuntimeSubject(opponentSubject) : null;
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

  resolveContest(input: ContestResolutionRequest): ContestResolutionResult {
    const profile = this.lookup.getContestProfile(input.profileId);
    if (input.actor.source === 'auto' || input.opponent.source === 'auto') {
      throw new Error('Auto resolution is not supported for contests');
    }
    const actor = this.lookup.getRuntimeSubject(input.actorSubject);
    const opponent = this.lookup.getRuntimeSubject(input.opponentSubject);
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
}

/** Migration wrapper for SW-65: composition and tests still call it. Removed with the others. */
export function createResolutionService(options: ResolutionServiceOptions): ResolutionService {
  return new ResolutionService(options.profiles, options.getSubject);
}
