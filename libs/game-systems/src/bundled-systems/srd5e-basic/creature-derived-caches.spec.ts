import { describe, it } from 'vitest';
import { z } from 'zod';
import { expect } from '@storywarden/shared/testing';
import { creatureDerivedCache, idsByKind, recordData } from '../../testing/srd5e-basic';

// The srd5e_v1 provider's derived cache for an encounter entity instantiated from each of
// srd5e-basic's creature records: the record's stat block at the paths a character's cache uses,
// which the resolution profiles read.

const ABILITIES = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'];

const total = z.object({ total: z.int() });

const creatureCacheSchema = z.strictObject({
  defense: z.strictObject({ hitPointsMax: z.int(), armorClass: z.int() }),
  checks: z.record(z.string(), total),
  saves: z.record(z.string(), total),
  skills: z.record(z.string(), total),
  attacks: z.record(z.string(), z.strictObject({ hitBonus: z.int() }))
});

const creatureRecordSchema = z.looseObject({
  armorClass: z.int(),
  hitPoints: z.looseObject({ average: z.int() }),
  abilities: z.record(z.string(), z.looseObject({ modifier: z.int(), save: z.int() })),
  actions: z.array(z.looseObject({ id: z.string().optional(), attackBonus: z.int().optional() }))
});

describe('srd5e-basic creature derived caches', () => {
  it.each(idsByKind('creature'))("computes %s's derived cache from its record", (id) => {
    const record = creatureRecordSchema.parse(recordData('creature', id));
    const cache = creatureCacheSchema.parse(creatureDerivedCache(id));
    const valuesOf = (key: 'modifier' | 'save') =>
      Object.fromEntries(
        Object.entries(record.abilities).map(([ability, scores]) => [
          ability,
          { total: scores[key] }
        ])
      );

    expect(cache.defense).toEqual({
      hitPointsMax: record.hitPoints.average,
      armorClass: record.armorClass
    });
    expect(Object.keys(cache.checks)).toEqual(ABILITIES);
    expect(cache.checks).toEqual(valuesOf('modifier'));
    expect(cache.saves).toEqual(valuesOf('save'));
    expect(Object.keys(cache.skills).sort()).toEqual(idsByKind('skill'));
    expect(cache.attacks).toEqual(
      Object.fromEntries(
        record.actions.flatMap((action) =>
          action.attackBonus === undefined ? [] : [[action.id, { hitBonus: action.attackBonus }]]
        )
      )
    );
  });

  it("gives the Goblin Warrior its stat block's numbers, and each skill it lacks its ability's modifier", () => {
    expect(creatureDerivedCache('goblin_warrior')).toEqual({
      defense: { hitPointsMax: 10, armorClass: 15 },
      checks: {
        strength: { total: -1 },
        dexterity: { total: 2 },
        constitution: { total: 0 },
        intelligence: { total: 0 },
        wisdom: { total: -1 },
        charisma: { total: -1 }
      },
      saves: {
        strength: { total: -1 },
        dexterity: { total: 2 },
        constitution: { total: 0 },
        intelligence: { total: 0 },
        wisdom: { total: -1 },
        charisma: { total: -1 }
      },
      skills: {
        acrobatics: { total: 2 },
        animal_handling: { total: -1 },
        arcana: { total: 0 },
        athletics: { total: -1 },
        deception: { total: -1 },
        history: { total: 0 },
        insight: { total: -1 },
        intimidation: { total: -1 },
        investigation: { total: 0 },
        medicine: { total: -1 },
        nature: { total: 0 },
        perception: { total: -1 },
        performance: { total: -1 },
        persuasion: { total: -1 },
        religion: { total: 0 },
        sleight_of_hand: { total: 2 },
        stealth: { total: 6 },
        survival: { total: -1 }
      },
      attacks: { scimitar: { hitBonus: 4 }, shortbow: { hitBonus: 4 } }
    });
  });

  it('reads the bonus of a skill a creature is proficient in from its record', () => {
    expect(creatureDerivedCache('wolf')).toMatchObject({
      skills: { perception: { total: 5 }, stealth: { total: 4 }, athletics: { total: 2 } },
      attacks: { bite: { hitBonus: 4 } }
    });
    expect(creatureDerivedCache('zombie')).toMatchObject({ attacks: { slam: { hitBonus: 3 } } });
  });
});
