import { z } from 'zod';

// The data the srd5e_v1 provider reads from a module's compendium records, by record kind. Each
// schema names only the fields the provider reads and lets a record carry more.

/** The six abilities, by the ids a sheet's `mechanics.abilities` and the compendium use. */
export const ABILITIES = [
  'strength',
  'dexterity',
  'constitution',
  'intelligence',
  'wisdom',
  'charisma'
] as const;

export type Ability = (typeof ABILITIES)[number];

const abilitySchema = z.enum(ABILITIES);

/** One row of a class's table: what a character of the class has at that class level. */
const classLevelSchema = z.looseObject({
  level: z.int().min(1),
  proficiencyBonus: z.int().min(0),
  /** Uses of a limited feature at this level, by the feature's id (`second_wind: 2`). */
  featureUses: z.record(z.string(), z.int().min(0)).default({}),
  /** Spell slots by spell level, from level 1. */
  spellSlots: z.array(z.int().min(0)).default([]),
  /** The cantrips a spellcasting class knows at this level. */
  cantrips: z.int().min(0).optional(),
  /** How many spells of level 1 and higher a class that prepares spells prepares at this level. */
  preparedSpells: z.int().min(0).optional()
});

export type Srd5eClassLevel = z.output<typeof classLevelSchema>;

export const classDataSchema = z.looseObject({
  hitDie: z
    .string()
    .regex(/^d[1-9][0-9]*$/, 'a hit die such as d8')
    .transform((die) => Number(die.slice(1))),
  savingThrowProficiencies: z.array(abilitySchema),
  weaponProficiencies: z.array(z.enum(['simple', 'martial'])).default([]),
  armorTraining: z.array(z.enum(['light', 'medium', 'heavy', 'shield'])).default([]),
  spellcastingAbility: abilitySchema.optional(),
  levels: z.array(classLevelSchema)
});

export const subclassDataSchema = z.looseObject({ classId: z.string().min(1) });

export const featureDataSchema = z.looseObject({
  /** The class level a class or subclass feature comes at. */
  level: z.int().min(1).default(1),
  /** How much the feature raises the Hit Point maximum for each character level. */
  hitPointBonusPerLevel: z.int().default(0),
  /** The spells a character with the feature always has prepared, such as a domain's spells. */
  alwaysPreparedSpellIds: z.array(z.string().min(1)).default([])
});

export const spellDataSchema = z.looseObject({ level: z.int().min(0) });

export const skillDataSchema = z.looseObject({ ability: abilitySchema });

export const itemDataSchema = z.looseObject({
  itemType: z.string().min(1),
  equipSlot: z.string().min(1).optional()
});

export const weaponDataSchema = z
  .looseObject({
    weaponCategory: z.enum(['simple', 'martial']),
    weaponType: z.enum(['melee', 'ranged']),
    properties: z.array(z.string()).default([])
  })
  .transform((data) => ({
    category: data.weaponCategory,
    type: data.weaponType,
    finesse: data.properties.includes('finesse')
  }));

export const armorDataSchema = z
  .looseObject({
    armorClass: z.looseObject({
      base: z.int(),
      addsDexterity: z.boolean(),
      dexterityCap: z.int().min(0).optional()
    })
  })
  .transform((data) => data.armorClass);

export const shieldDataSchema = z
  .looseObject({ armorClass: z.looseObject({ bonus: z.int() }) })
  .transform((data) => data.armorClass);
