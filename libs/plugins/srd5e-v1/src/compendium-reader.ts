import { z } from 'zod';
import type { AdvancementCompendium, AdvancementCompendiumRecord } from '@storywarden/characters';
import type { PackScopedRef } from '@storywarden/shared/domain';
import {
  armorDataSchema,
  classDataSchema,
  featureDataSchema,
  itemDataSchema,
  shieldDataSchema,
  skillDataSchema,
  subclassDataSchema,
  weaponDataSchema,
  type Ability
} from './compendium-records';
import { InvalidCompendiumRecordError } from './invalid-compendium-record.error';
import { UnknownCompendiumRecordError } from './unknown-compendium-record.error';

/** A class record: its traits, its table by level, and the spells it offers. */
export type Srd5eClass = { id: string; offeredSpells: PackScopedRef[] } & z.output<
  typeof classDataSchema
>;

/** A species record and the features it grants. */
export type Srd5eSpecies = { id: string; grantedFeatures: PackScopedRef[] };

/** A background record and the feats it grants. */
export type Srd5eBackground = { id: string; grantedFeats: PackScopedRef[] };

export type Srd5eFeature = { id: string } & z.output<typeof featureDataSchema>;

/**
 * An item record: its type and slot, and the weapon, armor or shield data that only an item of
 * that type has.
 */
export type Srd5eItem = { id: string } & z.output<typeof itemDataSchema> & {
    weapon?: z.output<typeof weaponDataSchema>;
    armor?: z.output<typeof armorDataSchema>;
    shield?: z.output<typeof shieldDataSchema>;
  };

export type Srd5eSkill = { id: string; ability: Ability };

function indexByKind(compendium: AdvancementCompendium) {
  const byKind = new Map<string, AdvancementCompendiumRecord[]>();

  for (const record of compendium) {
    const records = byKind.get(record.kind) ?? [];

    records.push(record);
    byKind.set(record.kind, records);
  }

  return byKind;
}

function read<TSchema extends z.ZodType>(
  record: AdvancementCompendiumRecord,
  schema: TSchema
): z.output<TSchema> {
  const parsed = schema.safeParse(record.data);

  if (!parsed.success) {
    throw new InvalidCompendiumRecordError(
      record.kind,
      record.id,
      `lacks data the srd5e_v1 provider reads: ${z.prettifyError(parsed.error)}`
    );
  }

  return parsed.data;
}

function targetsOf(record: AdvancementCompendiumRecord, relationshipKind: string) {
  return record.relationships
    .filter((relationship) => relationship.kind === relationshipKind)
    .map((relationship) => ({ kind: relationship.target.kind, id: relationship.target.id }));
}

/**
 * Reads the records of a module's compendium that the srd5e_v1 provider needs, by kind. A sheet
 * names a class, species or background by its record's name or id, and anything else by id. A
 * record the compendium lacks fails with `UnknownCompendiumRecordError`, and one whose data the
 * provider cannot read with `InvalidCompendiumRecordError`; nothing falls back to zero.
 */
export function createCompendiumReader(compendium: AdvancementCompendium) {
  const byKind = indexByKind(compendium);
  const find = (kind: string, key: string, matchName = false) => {
    const record = byKind
      .get(kind)
      ?.find((entry) => entry.id === key || (matchName && entry.name === key));

    if (!record) {
      throw new UnknownCompendiumRecordError(kind, key);
    }

    return record;
  };

  return {
    characterClass: (nameOrId: string): Srd5eClass => {
      const record = find('class', nameOrId, true);

      return {
        ...read(record, classDataSchema),
        id: record.id,
        offeredSpells: targetsOf(record, 'offers_spell')
      };
    },
    subclassClassId: (id: string): string => read(find('subclass', id), subclassDataSchema).classId,
    species: (nameOrId: string): Srd5eSpecies => {
      const record = find('species', nameOrId, true);

      return { id: record.id, grantedFeatures: targetsOf(record, 'grants_feature') };
    },
    background: (nameOrId: string): Srd5eBackground => {
      const record = find('background', nameOrId, true);

      return { id: record.id, grantedFeats: targetsOf(record, 'grants_feat') };
    },
    feature: (id: string): Srd5eFeature => ({
      ...read(find('feature', id), featureDataSchema),
      id
    }),
    item: (id: string): Srd5eItem => {
      const record = find('item', id);
      const item = { ...read(record, itemDataSchema), id };

      switch (item.itemType) {
        case 'weapon':
          return { ...item, weapon: read(record, weaponDataSchema) };
        case 'armor':
          return { ...item, armor: read(record, armorDataSchema) };
        case 'shield':
          return { ...item, shield: read(record, shieldDataSchema) };
        default:
          return item;
      }
    },
    skills: (): Srd5eSkill[] =>
      (byKind.get('skill') ?? []).map((record) => ({
        id: record.id,
        ability: read(record, skillDataSchema).ability
      }))
  };
}
