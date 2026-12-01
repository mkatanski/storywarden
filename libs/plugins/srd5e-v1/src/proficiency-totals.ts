import type { Srd5eClass, Srd5eSkill } from './compendium-reader';
import { ABILITIES, type Ability } from './compendium-records';
import { abilityModifier } from './derived-values';
import { UnknownCompendiumRecordError } from './unknown-compendium-record.error';
import { abilitiesFromSheet, skillProficienciesFromSheet } from './sheet-readers';

type Total = { total: number };

/** A total for each key, as the derived cache keeps check, save and skill totals. */
export function totalsBy<K extends string>(
  keys: readonly K[],
  total: (key: K) => number
): Record<K, Total> {
  return Object.fromEntries(keys.map((key) => [key, { total: total(key) }])) as Record<K, Total>;
}

/**
 * The check, skill and saving throw totals of a sheet, by ability and by the compendium's skills:
 * an ability check adds the ability's modifier; a skill check adds its ability's modifier, and a
 * saving throw its own, plus the proficiency bonus when the character is proficient. Skill
 * proficiencies come from the sheet, which may name only the compendium's skills, and saving
 * throw proficiencies from the class.
 */
export function proficiencyTotals(input: {
  moduleSheet: Record<string, unknown>;
  skills: Srd5eSkill[];
  characterClass: Srd5eClass | undefined;
  proficiencyBonus: number;
}) {
  const abilities = abilitiesFromSheet(input.moduleSheet);
  const modifierOf = (ability: Ability) => abilityModifier(abilities[ability]);
  const proficientSkills = skillProficienciesFromSheet(input.moduleSheet);
  const proficientSaves = new Set(input.characterClass?.savingThrowProficiencies);
  const withProficiency = (proficient: boolean) => (proficient ? input.proficiencyBonus : 0);
  const skills = new Map(input.skills.map((skill) => [skill.id, skill.ability]));
  const unknownSkill = [...proficientSkills].find((skill) => !skills.has(skill));

  if (unknownSkill !== undefined) {
    throw new UnknownCompendiumRecordError('skill', unknownSkill);
  }

  return {
    checks: totalsBy(ABILITIES, modifierOf),
    skills: Object.fromEntries(
      [...skills].map(([skill, ability]) => [
        skill,
        { total: modifierOf(ability) + withProficiency(proficientSkills.has(skill)) }
      ])
    ),
    saves: totalsBy(
      ABILITIES,
      (ability) => modifierOf(ability) + withProficiency(proficientSaves.has(ability))
    )
  };
}
