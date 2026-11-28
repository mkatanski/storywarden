import { Injectable } from '@nestjs/common';
import type { CampaignContext } from '@storywarden/shared/domain';
import { evaluateSummedValue } from '../domain/summed-value-evaluator';
import { resolveAutoClassification, resolveClassification } from './checks-service/classification';
import { CheckLookup } from './checks-service/lookup';
import { resolveParticipantTotal } from './checks-service/participant';
import type {
  AttackResolutionRequest,
  AttackResolutionResult,
  CheckResolutionRequest,
  CheckResolutionResult,
  ContestResolutionRequest,
  ContestResolutionResult,
  CheckProfile,
  CheckVisibility,
  SaveResolutionRequest,
  SaveResolutionResult,
  SummedValue
} from '../domain/check.types';

function createAttackTargetValue(profile: Extract<CheckProfile, { kind: 'attack' }>): SummedValue {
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
function combineVisibilities(left: CheckVisibility, right: CheckVisibility): CheckVisibility {
  return left === 'hidden' || right === 'hidden' ? 'hidden' : 'public';
}

/**
 * Resolves checks, saves, attacks and contests against the resolution profiles of the module the
 * campaign of the call is pinned to, on the subjects that campaign can name. Each participant is
 * rolled from its own seed, so the same request always gives the same result.
 */
@Injectable()
export class ChecksService {
  constructor(private readonly lookup: CheckLookup) {}

  resolveCheck(campaign: CampaignContext, input: CheckResolutionRequest): CheckResolutionResult {
    const profile = this.lookup.getCheckProfile(campaign, input.profileId);
    const actor = this.lookup.getRuntimeSubject(campaign, input.actorSubject);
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

  resolveSave(campaign: CampaignContext, input: SaveResolutionRequest): SaveResolutionResult {
    const profile = this.lookup.getSaveProfile(campaign, input.profileId);
    const actor = this.lookup.getRuntimeSubject(campaign, input.actorSubject);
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

  resolveAttack(campaign: CampaignContext, input: AttackResolutionRequest): AttackResolutionResult {
    const profile = this.lookup.getAttackProfile(campaign, input.profileId);
    const actor = this.lookup.getRuntimeSubject(campaign, input.actorSubject);
    const opponentSubject = input.opponentSubject ?? null;
    const opponent = opponentSubject
      ? this.lookup.getRuntimeSubject(campaign, opponentSubject)
      : null;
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

  resolveContest(
    campaign: CampaignContext,
    input: ContestResolutionRequest
  ): ContestResolutionResult {
    const profile = this.lookup.getContestProfile(campaign, input.profileId);
    if (input.actor.source === 'auto' || input.opponent.source === 'auto') {
      throw new Error('Auto resolution is not supported for contests');
    }
    const actor = this.lookup.getRuntimeSubject(campaign, input.actorSubject);
    const opponent = this.lookup.getRuntimeSubject(campaign, input.opponentSubject);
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
