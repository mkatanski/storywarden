import { abilityModifier } from './derived-values';
import {
  abilitiesFromSheet,
  classNameFromSheet,
  skillProficienciesFromSheet
} from './sheet-readers';

const ABILITIES = [
  'strength',
  'dexterity',
  'constitution',
  'intelligence',
  'wisdom',
  'charisma'
] as const;

type Ability = (typeof ABILITIES)[number];

/** Each SRD 5.2.1 skill, by the id the sheet and the `skill_check` profile use, and its ability. */
const SKILL_ABILITIES = {
  acrobatics: 'dexterity',
  animal_handling: 'wisdom',
  arcana: 'intelligence',
  athletics: 'strength',
  deception: 'charisma',
  history: 'intelligence',
  insight: 'wisdom',
  intimidation: 'charisma',
  investigation: 'intelligence',
  medicine: 'wisdom',
  nature: 'intelligence',
  perception: 'wisdom',
  performance: 'charisma',
  persuasion: 'charisma',
  religion: 'intelligence',
  sleight_of_hand: 'dexterity',
  stealth: 'dexterity',
  survival: 'wisdom'
} as const satisfies Record<string, Ability>;

/** The saving throws each class of the slice is proficient in, from its SRD 5.2.1 core traits. */
const CLASS_SAVING_THROWS: Partial<Record<string, readonly Ability[]>> = {
  Fighter: ['strength', 'constitution'],
  Cleric: ['wisdom', 'charisma']
};

type Total = { total: number };

function totalsBy<K extends string>(
  keys: readonly K[],
  total: (key: K) => number
): Record<K, Total> {
  return Object.fromEntries(keys.map((key) => [key, { total: total(key) }])) as Record<K, Total>;
}

/**
 * The check, skill and saving throw totals of a sheet, by ability and skill: an ability check adds
 * the ability's modifier; a skill check, and a saving throw, add the proficiency bonus as well
 * when the character is proficient. Skill proficiencies come from the sheet, saving throw
 * proficiencies from its class.
 */
export function proficiencyTotals(input: {
  moduleSheet: Record<string, unknown>;
  proficiencyBonus: number;
}) {
  const abilities = abilitiesFromSheet(input.moduleSheet);
  const modifierOf = (ability: Ability) => abilityModifier(abilities[ability]);
  const proficientSkills = skillProficienciesFromSheet(input.moduleSheet);
  const proficientSaves = new Set(CLASS_SAVING_THROWS[classNameFromSheet(input.moduleSheet)]);
  const withProficiency = (proficient: boolean) => (proficient ? input.proficiencyBonus : 0);
  const skillIds = Object.keys(SKILL_ABILITIES) as (keyof typeof SKILL_ABILITIES)[];

  return {
    checks: totalsBy(ABILITIES, modifierOf),
    skills: totalsBy(
      skillIds,
      (skill) => modifierOf(SKILL_ABILITIES[skill]) + withProficiency(proficientSkills.has(skill))
    ),
    saves: totalsBy(
      ABILITIES,
      (ability) => modifierOf(ability) + withProficiency(proficientSaves.has(ability))
    )
  };
}
