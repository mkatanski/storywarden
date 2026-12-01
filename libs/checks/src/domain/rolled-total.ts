import type { ParticipantRequest, CheckRoll, CheckSpecialFlag } from './check.types';
import { CheckVisibility } from './value-objects/check-visibility';
import { DiceExpression } from './value-objects/dice-expression';

type RolledParticipantRequest = Extract<ParticipantRequest, { source: 'rolled' | 'hidden_roll' }>;

function buildSpecialFlags(naturalD20: number): CheckSpecialFlag[] {
  const specialFlags: CheckSpecialFlag[] = [];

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
  source: RolledParticipantRequest['source'],
  seed: number,
  modifier: number,
  edge?: RolledParticipantRequest['edge']
) {
  const advantageCount = edge?.advantageCount ?? 0;
  const disadvantageCount = edge?.disadvantageCount ?? 0;
  const isAdvantage = advantageCount > 0 && disadvantageCount === 0;
  const isDisadvantage = disadvantageCount > 0 && advantageCount === 0;
  const rollVisibility = CheckVisibility.ofRoll(source).level;

  if (!isAdvantage && !isDisadvantage) {
    const rolled = DiceExpression.d20.roll(seed);
    const naturalD20 = rolled.rolls[0];
    const total = naturalD20 + modifier;
    const roll: CheckRoll = {
      notation: '1d20',
      seed,
      rollAlgorithm: rolled.rollAlgorithm,
      rolls: [naturalD20],
      kept: [naturalD20],
      modifier,
      total,
      naturalD20
    };

    return {
      roll,
      total,
      rollVisibility,
      appliedRollMode: 'normal' as const,
      specialFlags: buildSpecialFlags(naturalD20)
    };
  }

  const rolled = DiceExpression.twoD20.roll(seed);
  const keptValue = isAdvantage ? Math.max(...rolled.rolls) : Math.min(...rolled.rolls);
  const keptIndex = rolled.rolls.indexOf(keptValue);
  const dropped = rolled.rolls.filter((_, index) => index !== keptIndex);
  const total = keptValue + modifier;
  const roll: CheckRoll = {
    notation: '2d20',
    seed,
    rollAlgorithm: rolled.rollAlgorithm,
    rolls: rolled.rolls,
    kept: [keptValue],
    dropped,
    modifier,
    total,
    naturalD20: keptValue
  };

  return {
    roll,
    total,
    rollVisibility,
    appliedRollMode: isAdvantage ? ('advantage' as const) : ('disadvantage' as const),
    specialFlags: buildSpecialFlags(keptValue)
  };
}
