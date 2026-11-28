import { rollDice } from '../../domain/dice';
import type {
  ParticipantRequest,
  ResolutionSpecialFlag,
  ResolutionVisibility
} from '../../domain/check.types';

type RolledParticipantRequest = Extract<ParticipantRequest, { source: 'rolled' | 'hidden_roll' }>;

function baseRollVisibility(source: 'rolled' | 'hidden_roll'): ResolutionVisibility {
  return source === 'hidden_roll' ? 'hidden' : 'public';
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

/** Rolls a seeded d20 (two with advantage or disadvantage) and adds the modifier. */
export function resolveRolledTotal(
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
