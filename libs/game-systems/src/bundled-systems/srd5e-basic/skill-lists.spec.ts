import { readFileSync } from 'node:fs';
import YAML from 'yaml';
import { z } from 'zod';
import { describe, it } from 'vitest';
import { getPointer } from '@storywarden/shared/util';
import { defined, expect } from '@storywarden/shared/testing';
import { loadSystemModule } from '../../infrastructure/system-module.loader';
import { builtInAdvancementProviders } from '../../testing/providers';
import { idsByKind, moduleUrl, recordData } from '../../testing/srd5e-basic';

// The compendium's `skill` records are the module's skills. Three other files must list them as
// literal values, because neither format can read a compendium: the `skill_check` profile's
// parameter (the GM sees its values, and a resolve tool refuses any other before it reads a
// sheet) and the character schema's enums (JSON Schema). These specs keep the lists in step.

const system = loadSystemModule(moduleUrl, builtInAdvancementProviders);
const characterSchema: unknown = YAML.parse(readFileSync(system.character.schemaPath, 'utf8'));
const ids = z.array(z.string());
const sorted = (values: readonly string[]) => [...values].sort();

/**
 * The skills the character schema lets a sheet record from `source` (`class` or `background`)
 * when its `identity.<field>` is `name`.
 */
function schemaSkillsFor(field: string, name: string, source: string) {
  const rules = z.array(z.unknown()).parse(getPointer(characterSchema, '/allOf'));
  const skillsOf = (rule: unknown) =>
    getPointer(
      rule,
      `/then/properties/mechanics/properties/skillProficiencies/properties/${source}/items/enum`
    );
  const rule = defined(
    rules.find(
      (entry) =>
        getPointer(entry, `/if/properties/identity/properties/${field}/const`) === name &&
        skillsOf(entry) !== undefined
    ),
    `the character schema's ${source} skills for ${field} ${name}`
  );

  return ids.parse(skillsOf(rule));
}

describe('srd5e-basic skill lists', () => {
  it('holds the 18 SRD 5.2.1 skills, each with its ability', () => {
    expect(
      Object.fromEntries(idsByKind('skill').map((id) => [id, recordData('skill', id)?.ability]))
    ).toEqual({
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
    });
  });

  it("takes the compendium's skills as skill_check's argument, and lets a sheet record only those", () => {
    const skillCheck = system.resolution?.profiles.find((profile) => profile.id === 'skill_check');
    const parameter = skillCheck?.parameters?.find((entry) => entry.name === 'skill');

    expect(parameter?.kind === 'enum' ? sorted(parameter.values) : undefined).toEqual(
      idsByKind('skill')
    );
    expect(sorted(ids.parse(getPointer(characterSchema, '/definitions/skill/enum')))).toEqual(
      idsByKind('skill')
    );
  });

  it("lets a sheet record the skills of its class's and its background's compendium records", () => {
    const skillRecords = new Set(idsByKind('skill'));

    for (const [id, name] of [
      ['fighter', 'Fighter'],
      ['cleric', 'Cleric']
    ] as const) {
      const choices = ids.parse(
        getPointer(recordData('class', id), '/skillProficiencyChoices/from')
      );

      expect(
        choices.every((skill) => skillRecords.has(skill)),
        id
      ).toBe(true);
      expect(sorted(schemaSkillsFor('className', name, 'class')), id).toEqual(sorted(choices));
    }

    for (const [id, name] of [
      ['acolyte', 'Acolyte'],
      ['criminal', 'Criminal'],
      ['sage', 'Sage'],
      ['soldier', 'Soldier']
    ] as const) {
      const skills = ids.parse(getPointer(recordData('background', id), '/skillProficiencies'));

      expect(
        skills.every((skill) => skillRecords.has(skill)),
        id
      ).toBe(true);
      expect(sorted(schemaSkillsFor('background', name, 'background')), id).toEqual(sorted(skills));
    }
  });
});
