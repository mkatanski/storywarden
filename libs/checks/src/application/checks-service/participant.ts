import { evaluateSummedValue } from '../../domain/summed-value-evaluator';
import type {
  AppliedRollMode,
  ParticipantRequest,
  ResolutionModifier,
  ResolutionRoll,
  ResolutionSpecialFlag,
  ResolutionVisibility,
  SummedValue
} from '../../domain/check.types';
import type { ResolutionSubject } from './lookup';
import { resolveRolledTotal } from './rolls';

export type ResolvedParticipant = {
  sourceOfResolution: ParticipantRequest['source'];
  rollVisibility: ResolutionVisibility;
  appliedRollMode?: AppliedRollMode;
  reasonCode?: string;
  rolls: ResolutionRoll[];
  modifiers: ResolutionModifier[];
  total: number;
  specialFlags: ResolutionSpecialFlag[];
};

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

/** Resolves one participant's total by its source: rolled, hidden roll, passive or auto. */
export function resolveParticipantTotal(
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
