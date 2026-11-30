import { evaluateSummedValue, type EvaluationContext } from './summed-value-evaluator';
import type {
  AppliedRollMode,
  ParticipantRequest,
  CheckModifier,
  CheckRoll,
  CheckSpecialFlag,
  CheckVisibilityLevel,
  DrawSeed,
  SummedValue
} from './check.types';
import { InvalidCheckRequestError } from './invalid-check-request.error';
import { resolveRolledTotal } from './rolled-total';

export type ResolvedParticipant = {
  sourceOfResolution: ParticipantRequest['source'];
  rollVisibility: CheckVisibilityLevel;
  appliedRollMode?: AppliedRollMode;
  reasonCode?: string;
  rolls: CheckRoll[];
  modifiers: CheckModifier[];
  total: number;
  specialFlags: CheckSpecialFlag[];
};

/** The subjects a participant's values are read from, with the request's profile arguments. */
export type ParticipantSubjects = EvaluationContext;

function resolvePassiveTotal(
  passive: SummedValue | undefined,
  subjects: ParticipantSubjects,
  reasonCode: string
): Omit<ResolvedParticipant, 'sourceOfResolution'> {
  if (!passive) {
    throw InvalidCheckRequestError.passiveUnavailable();
  }

  const evaluated = evaluateSummedValue(passive, subjects);

  return {
    rollVisibility: 'public',
    reasonCode,
    rolls: [],
    modifiers: evaluated.modifiers,
    total: evaluated.total,
    specialFlags: []
  };
}

/**
 * Resolves one participant's total by its source: rolled, hidden roll, passive or auto. Only a
 * rolled or hidden roll draws a seed, with `drawSeed`, and only once its modifier is known.
 */
export function resolveParticipantTotal(
  subjects: ParticipantSubjects,
  participant: ParticipantRequest,
  modifierValue: SummedValue,
  passiveValue: SummedValue | undefined,
  drawSeed: DrawSeed
): ResolvedParticipant {
  switch (participant.source) {
    case 'rolled':
    case 'hidden_roll': {
      const modifier = evaluateSummedValue(modifierValue, subjects);
      const rolled = resolveRolledTotal(
        participant.source,
        drawSeed(),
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
      const passive = resolvePassiveTotal(passiveValue, subjects, participant.reasonCode);

      return {
        sourceOfResolution: 'passive',
        ...passive
      };
    }
    case 'auto': {
      const modifier = evaluateSummedValue(modifierValue, subjects);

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
