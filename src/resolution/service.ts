import { rollDice } from '../engine/dice.js';
import type { RuntimeSubjectRef } from '../runtime-subjects/types.js';
import type {
  AttackResolutionRequest,
  AttackResolutionResult,
  AppliedRollMode,
  CheckResolutionRequest,
  CheckResolutionResult,
  ContestResolutionRequest,
  ContestResolutionResult,
  ParticipantRequest,
  RequestedClassification,
  ResolutionClassification,
  ResolutionModifier,
  ResolutionProfile,
  ResolutionResult,
  ResolutionRoll,
  ResolutionSpecialFlag,
  ResolutionVisibility,
  SaveResolutionRequest,
  SaveResolutionResult,
  SummedValue
} from './types.js';
import { evaluateSummedValue } from './evaluator.js';

type ResolutionSubject = {
  moduleSheet: Record<string, unknown>;
  derivedCache: Record<string, unknown>;
};

type ResolutionServiceOptions = {
  profiles: ResolutionProfile[];
  getSubject: (subject: RuntimeSubjectRef) => ResolutionSubject | null;
};

type RolledParticipantRequest = Extract<ParticipantRequest, { source: 'rolled' | 'hidden_roll' }>;

type ResolvedParticipant = {
  sourceOfResolution: ParticipantRequest['source'];
  rollVisibility: ResolutionVisibility;
  appliedRollMode?: AppliedRollMode;
  reasonCode?: string;
  rolls: ResolutionRoll[];
  modifiers: ResolutionModifier[];
  total: number;
  specialFlags: ResolutionSpecialFlag[];
};

/** Shape check only: an unknown kind or id is reported later as "subject not found". */
function isSubjectReference(value: unknown): value is RuntimeSubjectRef {
  return typeof value === 'object' && value !== null && 'kind' in value && 'id' in value;
}

function baseRollVisibility(source: 'rolled' | 'hidden_roll'): ResolutionVisibility {
  return source === 'hidden_roll' ? 'hidden' : 'public';
}

function combineVisibilities(
  left: ResolutionVisibility,
  right: ResolutionVisibility
): ResolutionVisibility {
  return left === 'hidden' || right === 'hidden' ? 'hidden' : 'public';
}

function buildSpecialFlags(naturalD20: number): ResolutionSpecialFlag[] {
  const specialFlags: ResolutionSpecialFlag[] = [];

  if (naturalD20 === 1) {
    specialFlags.push('nat_1');
  }

  if (naturalD20 === 20) {
    specialFlags.push('nat_20');
  }

  return specialFlags;
}

function resolveClassification(
  passed: boolean,
  requestedClassification?: RequestedClassification
): ResolutionClassification {
  if (!passed) {
    if (requestedClassification === 'success_with_cost') {
      throw new Error('success_with_cost is only valid on a successful resolution');
    }

    return 'failure' as const;
  }

  return requestedClassification ?? 'success';
}

function resolveAutoClassification(
  requestedClassification?: RequestedClassification
): ResolutionClassification {
  return requestedClassification ?? 'success';
}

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

function resolvePassiveTotal(
  passive: SummedValue | undefined,
  context: {
    actor: ResolutionSubject;
    opponent: ResolutionSubject | null;
  },
  reasonCode: string
): Omit<ResolvedParticipant, 'sourceOfResolution'> {
  if (!passive) {
    throw new Error('Passive resolution is not available for this profile');
  }

  const evaluated = evaluateSummedValue(passive, context);

  return {
    rollVisibility: 'public',
    reasonCode,
    rolls: [],
    modifiers: evaluated.modifiers,
    total: evaluated.total,
    specialFlags: []
  };
}

export function createResolutionService(options: ResolutionServiceOptions) {
  const profiles = new Map(options.profiles.map((profile) => [profile.id, profile] as const));

  function getProfile(profileId: string) {
    const profile = profiles.get(profileId);

    if (!profile) {
      throw new Error(`Resolution profile not found: ${profileId}`);
    }

    return profile;
  }

  function getCheckProfile(profileId: string) {
    const profile = getProfile(profileId);

    if (profile.kind !== 'check') {
      throw new Error(`Resolution profile not found: ${profileId}`);
    }

    return profile;
  }

  function getSaveProfile(profileId: string) {
    const profile = getProfile(profileId);

    if (profile.kind !== 'save') {
      throw new Error(`Resolution profile not found: ${profileId}`);
    }

    return profile;
  }

  function getAttackProfile(profileId: string) {
    const profile = getProfile(profileId);

    if (profile.kind !== 'attack') {
      throw new Error(`Resolution profile not found: ${profileId}`);
    }

    return profile;
  }

  function getContestProfile(profileId: string) {
    const profile = getProfile(profileId);

    if (profile.kind !== 'contest') {
      throw new Error(`Resolution profile not found: ${profileId}`);
    }

    return profile;
  }

  // Requests can arrive without a valid subject at runtime (for example the legacy
  // actorCharacterId shape), so the subject is checked as unknown input.
  function getRuntimeSubject(subject: unknown) {
    if (!isSubjectReference(subject)) {
      throw new Error('Resolution subject not found: invalid subject reference');
    }

    const runtimeSubject = options.getSubject(subject);

    if (!runtimeSubject) {
      if (subject.kind === 'character') {
        throw new Error(`Resolution character not found: ${subject.id}`);
      }

      throw new Error(`Resolution subject not found: ${subject.kind}:${subject.id}`);
    }

    return runtimeSubject;
  }

  function resolveRolledTotal(
    source: 'rolled' | 'hidden_roll',
    seed: number,
    modifier: number,
    edge?: RolledParticipantRequest['edge']
  ) {
    const advantageCount = edge?.advantageCount ?? 0;
    const disadvantageCount = edge?.disadvantageCount ?? 0;
    const isAdvantage = advantageCount > 0 && disadvantageCount === 0;
    const isDisadvantage = disadvantageCount > 0 && advantageCount === 0;

    if (!isAdvantage && !isDisadvantage) {
      const rolled = rollDice('1d20', seed);
      const naturalD20 = rolled.rolls[0];
      const total = naturalD20 + modifier;

      return {
        roll: {
          notation: '1d20' as const,
          seed,
          rolls: [naturalD20],
          kept: [naturalD20],
          modifier,
          total,
          naturalD20
        },
        total,
        rollVisibility: baseRollVisibility(source),
        appliedRollMode: 'normal' as const,
        specialFlags: buildSpecialFlags(naturalD20)
      };
    }

    const rolled = rollDice('2d20', seed);
    const keptValue = isAdvantage ? Math.max(...rolled.rolls) : Math.min(...rolled.rolls);
    const keptIndex = rolled.rolls.indexOf(keptValue);
    const dropped = rolled.rolls.filter((_, index) => index !== keptIndex);
    const total = keptValue + modifier;

    return {
      roll: {
        notation: '2d20' as const,
        seed,
        rolls: rolled.rolls,
        kept: [keptValue],
        dropped,
        modifier,
        total,
        naturalD20: keptValue
      },
      total,
      rollVisibility: baseRollVisibility(source),
      appliedRollMode: isAdvantage ? ('advantage' as const) : ('disadvantage' as const),
      specialFlags: buildSpecialFlags(keptValue)
    };
  }

  function resolveParticipantTotal(
    actor: ResolutionSubject,
    participant: ParticipantRequest,
    modifierValue: SummedValue,
    passiveValue: SummedValue | undefined,
    opponent: ResolutionSubject | null,
    options?: {
      allowAuto?: boolean;
    }
  ): ResolvedParticipant {
    switch (participant.source) {
      case 'rolled':
      case 'hidden_roll': {
        const modifier = evaluateSummedValue(modifierValue, {
          actor,
          opponent
        });
        const rolled = resolveRolledTotal(
          participant.source,
          participant.seed,
          modifier.total,
          participant.edge
        );

        return {
          sourceOfResolution: participant.source,
          rollVisibility: rolled.rollVisibility,
          appliedRollMode: rolled.appliedRollMode,
          rolls: [rolled.roll],
          modifiers: modifier.modifiers,
          total: rolled.total,
          specialFlags: rolled.specialFlags
        };
      }
      case 'passive': {
        const passive = resolvePassiveTotal(
          passiveValue,
          { actor, opponent },
          participant.reasonCode
        );

        return {
          sourceOfResolution: 'passive',
          ...passive
        };
      }
      case 'auto': {
        if (options?.allowAuto === false) {
          throw new Error('Auto resolution is not supported for contests');
        }

        const modifier = evaluateSummedValue(modifierValue, {
          actor,
          opponent
        });

        return {
          sourceOfResolution: 'auto',
          rollVisibility: 'public',
          reasonCode: participant.reasonCode,
          rolls: [],
          modifiers: modifier.modifiers,
          total: modifier.total,
          specialFlags: []
        };
      }
    }
  }

  return {
    resolveCheck(input: CheckResolutionRequest): CheckResolutionResult {
      const profile = getCheckProfile(input.profileId);
      const actor = getRuntimeSubject(input.actorSubject);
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
    },

    resolveSave(input: SaveResolutionRequest): SaveResolutionResult {
      const profile = getSaveProfile(input.profileId);
      const actor = getRuntimeSubject(input.actorSubject);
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
    },

    resolveAttack(input: AttackResolutionRequest): AttackResolutionResult {
      const profile = getAttackProfile(input.profileId);
      const actor = getRuntimeSubject(input.actorSubject);
      const opponentSubject = input.opponentSubject ?? null;
      const opponent = opponentSubject ? getRuntimeSubject(opponentSubject) : null;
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
    },

    resolveContest(input: ContestResolutionRequest): ContestResolutionResult {
      const profile = getContestProfile(input.profileId);
      if (input.actor.source === 'auto' || input.opponent.source === 'auto') {
        throw new Error('Auto resolution is not supported for contests');
      }
      const actor = getRuntimeSubject(input.actorSubject);
      const opponent = getRuntimeSubject(input.opponentSubject);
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
  } satisfies {
    resolveCheck: (input: CheckResolutionRequest) => ResolutionResult;
    resolveSave: (input: SaveResolutionRequest) => ResolutionResult;
    resolveAttack: (input: AttackResolutionRequest) => ResolutionResult;
    resolveContest: (input: ContestResolutionRequest) => ResolutionResult;
  };
}
