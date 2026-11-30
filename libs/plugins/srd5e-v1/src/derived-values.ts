import type { Srd5eClass, Srd5eSpecies } from './compendium-reader';
import type { Srd5eClassLevel } from './compendium-records';
import { InvalidCompendiumRecordError } from './invalid-compendium-record.error';
import type { Srd5eLookup } from './lookup';

// The SRD 5.2.1 rules the provider applies to the numbers a module's compendium holds.

/**
 * The spell levels the derived cache always holds slots for, since the module's resources read
 * them.
 */
const SPELL_SLOT_LEVELS = [1, 2] as const;

export function sumTrackRanks(tracks: Array<{ rank?: number }>) {
  return tracks.reduce((sum, track) => sum + (track.rank ?? 0), 0);
}

export function abilityModifier(score: unknown) {
  if (typeof score !== 'number' || !Number.isFinite(score)) {
    return 0;
  }

  return Math.floor((score - 10) / 2);
}

/**
 * The row of the class's table for `level`. A character with no level yet has none; a level the
 * table lacks is an error, since nothing the class gives at that level is known.
 */
export function classLevelOf(
  characterClass: Srd5eClass,
  level: number
): Srd5eClassLevel | undefined {
  if (level < 1) {
    return undefined;
  }

  const row = characterClass.levels.find((entry) => entry.level === level);

  if (!row) {
    throw new InvalidCompendiumRecordError(
      'class',
      characterClass.id,
      `has no row for level ${String(level)} in its levels table`
    );
  }

  return row;
}

/** How much the features a species grants raise the Hit Point maximum per character level. */
export function hitPointBonusPerLevel(lookup: Srd5eLookup, species: Srd5eSpecies | undefined) {
  return (species?.grantedFeatures ?? [])
    .filter((ref) => ref.kind === 'feature')
    .reduce((sum, ref) => sum + lookup.feature(ref.id).hitPointBonusPerLevel, 0);
}

/**
 * The Hit Point maximum: the hit die's highest roll plus the Constitution modifier at level 1, and
 * the die's fixed value (half the die plus one) plus the Constitution modifier, at least 1, for
 * each later level, plus what species features add per level. Without a class there is none.
 */
export function hitPointsMax(input: {
  characterClass: Srd5eClass | undefined;
  level: number;
  constitutionModifier: number;
  bonusPerLevel: number;
}) {
  const { characterClass, level, constitutionModifier } = input;

  if (!characterClass || level < 1) {
    return 0;
  }

  const die = characterClass.hitDie;
  const laterLevel = Math.max(1, die / 2 + 1 + constitutionModifier);

  return die + constitutionModifier + (level - 1) * laterLevel + input.bonusPerLevel * level;
}

/**
 * The Armor Class: 10 plus the Dexterity modifier without armor, or the armor's base plus the
 * Dexterity modifier the armor allows, and a shield's bonus when the class trains with shields.
 */
export function armorClass(input: {
  lookup: Srd5eLookup;
  armorId: string;
  shieldId: string;
  dexterityModifier: number;
  characterClass: Srd5eClass | undefined;
}) {
  const { lookup, dexterityModifier } = input;
  const armor = input.armorId ? lookup.item(input.armorId).armor : undefined;

  if (input.armorId && !armor) {
    throw new InvalidCompendiumRecordError('item', input.armorId, 'is not armor');
  }

  const shield = input.shieldId ? lookup.item(input.shieldId).shield : undefined;

  if (input.shieldId && !shield) {
    throw new InvalidCompendiumRecordError('item', input.shieldId, 'is not a shield');
  }

  const dexterity = !armor
    ? dexterityModifier
    : armor.addsDexterity
      ? Math.min(dexterityModifier, armor.dexterityCap ?? dexterityModifier)
      : 0;
  const shieldTrained = input.characterClass?.armorTraining.includes('shield') ?? false;

  return (armor?.base ?? 10) + dexterity + (shield && shieldTrained ? shield.bonus : 0);
}

/**
 * The attack bonus of each equipped weapon, by its item id: the Strength modifier for a melee
 * weapon, the Dexterity modifier for a ranged one, the better of the two for a finesse weapon,
 * and the proficiency bonus when the class is proficient with the weapon's category.
 */
export function weaponAttacks(input: {
  lookup: Srd5eLookup;
  weaponIds: string[];
  abilities: Record<string, unknown>;
  characterClass: Srd5eClass | undefined;
  proficiencyBonus: number;
}) {
  const strength = abilityModifier(input.abilities.strength);
  const dexterity = abilityModifier(input.abilities.dexterity);

  return Object.fromEntries(
    input.weaponIds.map((weaponId) => {
      const weapon = input.lookup.item(weaponId).weapon;

      if (!weapon) {
        throw new InvalidCompendiumRecordError('item', weaponId, 'is not a weapon');
      }

      const ability = weapon.finesse
        ? Math.max(strength, dexterity)
        : weapon.type === 'ranged'
          ? dexterity
          : strength;
      const proficient =
        input.characterClass?.weaponProficiencies.includes(weapon.category) ?? false;

      return [weaponId, { hitBonus: ability + (proficient ? input.proficiencyBonus : 0) }];
    })
  );
}

/** The spell attack modifier and save DC of a class with a spellcasting ability, else zeroes. */
export function spellcasting(input: {
  characterClass: Srd5eClass | undefined;
  abilities: Record<string, unknown>;
  proficiencyBonus: number;
}) {
  const ability = input.characterClass?.spellcastingAbility;

  if (!ability) {
    return { spellAttackModifier: 0, spellSaveDc: 0 };
  }

  const modifier = abilityModifier(input.abilities[ability]) + input.proficiencyBonus;

  return { spellAttackModifier: modifier, spellSaveDc: 8 + modifier };
}

/**
 * The uses of the class's limited features at its level, under the derived cache keys the
 * module's resources read.
 */
export function featureResources(classLevel: Srd5eClassLevel | undefined) {
  const uses: Partial<Record<string, number>> = classLevel?.featureUses ?? {};

  return {
    secondWindMax: uses.second_wind ?? 0,
    actionSurgeMax: uses.action_surge ?? 0,
    channelDivinityMax: uses.channel_divinity ?? 0
  };
}

/** The class's spell slots at its level, by spell level, with none for the levels it lacks. */
export function spellSlots(classLevel: Srd5eClassLevel | undefined): Record<number, number> {
  return {
    ...Object.fromEntries(SPELL_SLOT_LEVELS.map((spellLevel) => [spellLevel, 0])),
    ...Object.fromEntries((classLevel?.spellSlots ?? []).map((slots, index) => [index + 1, slots]))
  };
}
