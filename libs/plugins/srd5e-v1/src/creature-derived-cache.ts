import { z } from 'zod';
import type { EncounterEntityDerivedCacheInput } from '@storywarden/characters';
import { ABILITIES } from './compendium-records';
import { InvalidCompendiumRecordError } from './invalid-compendium-record.error';
import type { Srd5eLookup } from './lookup';
import { totalsBy } from './proficiency-totals';
import { UnknownCompendiumRecordError } from './unknown-compendium-record.error';

const creatureAbilitySchema = z.looseObject({ modifier: z.int(), save: z.int() });

/**
 * The data of a creature record that the provider reads: its stat block's Armor Class, average hit
 * points, each ability's modifier and saving throw, its skill bonuses by skill id, and its actions.
 * Like the other record schemas, it lets a record carry more.
 */
const creatureDataSchema = z.looseObject({
  armorClass: z.int(),
  hitPoints: z.looseObject({ average: z.int() }),
  abilities: z.looseObject({
    strength: creatureAbilitySchema,
    dexterity: creatureAbilitySchema,
    constitution: creatureAbilitySchema,
    intelligence: creatureAbilitySchema,
    wisdom: creatureAbilitySchema,
    charisma: creatureAbilitySchema
  }),
  skills: z.record(z.string(), z.int()).default({}),
  actions: z
    .array(
      z.looseObject({
        id: z.string().min(1).optional(),
        name: z.string().min(1),
        attackBonus: z.int().optional()
      })
    )
    .default([])
});

type CreatureData = z.output<typeof creatureDataSchema>;

function creatureData(recordId: string, moduleState: Record<string, unknown>): CreatureData {
  const parsed = creatureDataSchema.safeParse(moduleState);

  if (!parsed.success) {
    throw new InvalidCompendiumRecordError(
      'creature',
      recordId,
      `lacks data the srd5e_v1 provider reads: ${z.prettifyError(parsed.error)}`
    );
  }

  return parsed.data;
}

/**
 * The hit bonus of each of the creature's attack actions, by the action's id: every action with an
 * attack bonus needs an id of its own, which `weapon_attack` takes as its weapon.
 */
function attackActions(recordId: string, actions: CreatureData['actions']) {
  const attacks = new Map<string, { hitBonus: number }>();

  for (const action of actions) {
    if (action.attackBonus === undefined) {
      continue;
    }

    if (action.id === undefined) {
      throw new InvalidCompendiumRecordError(
        'creature',
        recordId,
        `has an attack action without an id: "${action.name}"`
      );
    }

    if (attacks.has(action.id)) {
      throw new InvalidCompendiumRecordError(
        'creature',
        recordId,
        `has two attack actions with the id "${action.id}"`
      );
    }

    attacks.set(action.id, { hitBonus: action.attackBonus });
  }

  return Object.fromEntries(attacks);
}

/**
 * The derived cache of an encounter entity instantiated from a creature record, at the paths a
 * character's cache uses: its Armor Class and average hit points as `defense`, each ability's
 * modifier as its check total and the record's save as its saving throw total, every skill of the
 * compendium at the record's bonus or else the modifier of the skill's ability, and the hit bonus
 * of each attack action. The record states these numbers, so nothing is computed from scores. An
 * entity of another blueprint kind gets an empty cache. A record without the data, a skill the
 * compendium lacks, and an attack action without an id of its own fail.
 */
export function srd5eCreatureDerivedCache(
  input: EncounterEntityDerivedCacheInput<Srd5eLookup>
): Record<string, unknown> {
  const { blueprintRef } = input;

  if (blueprintRef.kind !== 'creature') {
    return {};
  }

  const creature = creatureData(blueprintRef.id, input.moduleState);
  const skills = input.lookup.skills();
  const skillBonuses = new Map(Object.entries(creature.skills));
  const unknownSkill = [...skillBonuses.keys()].find(
    (skillId) => !skills.some((skill) => skill.id === skillId)
  );

  if (unknownSkill !== undefined) {
    throw new UnknownCompendiumRecordError('skill', unknownSkill);
  }

  return {
    defense: { hitPointsMax: creature.hitPoints.average, armorClass: creature.armorClass },
    checks: totalsBy(ABILITIES, (ability) => creature.abilities[ability].modifier),
    saves: totalsBy(ABILITIES, (ability) => creature.abilities[ability].save),
    skills: Object.fromEntries(
      skills.map((skill) => [
        skill.id,
        { total: skillBonuses.get(skill.id) ?? creature.abilities[skill.ability].modifier }
      ])
    ),
    attacks: attackActions(blueprintRef.id, creature.actions)
  };
}
