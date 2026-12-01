import { describe, it } from 'vitest';
import { expect, defined } from '@storywarden/shared/testing';
import {
  resolveAdvancementDerivedStateProviderFrom,
  withLookupCheck
} from '@storywarden/characters';
import { srd5eCreatureDerivedCache } from './creature-derived-cache';
import { createSrd5eV1Lookup } from './lookup';
import { srd5eV1Provider } from './provider';
import { testCompendium } from './testing/compendium';

const lookup = createSrd5eV1Lookup(testCompendium);

/** A wolf's stat block, as `srd5e-basic`'s creature record holds it, with what the input changes. */
function wolf(changes: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    size: 'Medium',
    armorClass: 12,
    hitPoints: { average: 11, formula: '2d8 + 2' },
    proficiencyBonus: 2,
    abilities: {
      strength: { score: 14, modifier: 2, save: 2 },
      dexterity: { score: 15, modifier: 2, save: 2 },
      constitution: { score: 12, modifier: 1, save: 1 },
      intelligence: { score: 3, modifier: -4, save: -4 },
      wisdom: { score: 12, modifier: 1, save: 3 },
      charisma: { score: 6, modifier: -2, save: -2 }
    },
    skills: { perception: 5 },
    actions: [
      { name: 'Multiattack', summary: 'Two bites.' },
      { id: 'bite', name: 'Bite', attackBonus: 4, summary: 'Melee bite attack.' }
    ],
    ...changes
  };
}

const creature = { kind: 'creature', id: 'wolf' };
const cacheOf = (moduleState: Record<string, unknown>, blueprintRef = creature) =>
  srd5eCreatureDerivedCache({ blueprintRef, moduleState, lookup });

describe('srd5eCreatureDerivedCache', () => {
  it("reads a creature's numbers from its record at the paths of a character's derived cache", () => {
    expect(cacheOf(wolf())).toEqual({
      defense: { hitPointsMax: 11, armorClass: 12 },
      checks: {
        strength: { total: 2 },
        dexterity: { total: 2 },
        constitution: { total: 1 },
        intelligence: { total: -4 },
        wisdom: { total: 1 },
        charisma: { total: -2 }
      },
      saves: {
        strength: { total: 2 },
        dexterity: { total: 2 },
        constitution: { total: 1 },
        intelligence: { total: -4 },
        wisdom: { total: 3 },
        charisma: { total: -2 }
      },
      // The record's bonus for Perception; every other skill of the compendium at its ability's
      // modifier.
      skills: {
        acrobatics: { total: 2 },
        arcana: { total: -4 },
        athletics: { total: 2 },
        insight: { total: 1 },
        intimidation: { total: -2 },
        perception: { total: 5 },
        religion: { total: -4 },
        survival: { total: 1 }
      },
      attacks: { bite: { hitBonus: 4 } }
    });
  });

  it('gives a creature without skills or attacks the modifiers of its abilities and no attack', () => {
    const cache = cacheOf(wolf({ skills: undefined, actions: [{ name: 'Wait', summary: '-' }] }));

    expect(cache).toMatchObject({ skills: { perception: { total: 1 } }, attacks: {} });
  });

  it('gives an entity of another blueprint kind an empty cache', () => {
    expect(cacheOf({}, { kind: 'trap', id: 'pit' })).toEqual({});
  });

  it('refuses a record whose data lacks what the provider reads', () => {
    expect(() => cacheOf(wolf({ armorClass: undefined, hitPoints: { formula: '2d8' } }))).toThrow(
      /^The creature "wolf" of the module's compendium lacks data the srd5e_v1 provider reads:[\s\S]*armorClass[\s\S]*hitPoints\.average/
    );
  });

  it('refuses a skill the compendium lacks, such as one keyed by its display name', () => {
    expect(() => cacheOf(wolf({ skills: { Perception: 5 } }))).toThrow(
      `The module's compendium has no skill "Perception"`
    );
  });

  it('refuses an attack action without an id of its own', () => {
    expect(() => cacheOf(wolf({ actions: [{ name: 'Bite', attackBonus: 4 }] }))).toThrow(
      `The creature "wolf" of the module's compendium has an attack action without an id: "Bite"`
    );
    expect(() =>
      cacheOf(
        wolf({
          actions: [
            { id: 'bite', name: 'Bite', attackBonus: 4 },
            { id: 'bite', name: 'Savage Bite', attackBonus: 5 }
          ]
        })
      )
    ).toThrow(
      `The creature "wolf" of the module's compendium has two attack actions with the id "bite"`
    );
  });

  it("is the srd5e_v1 provider's cache for encounter entities, which checks its lookup once registered", () => {
    const provider = resolveAdvancementDerivedStateProviderFrom('srd5e_v1', {
      [srd5eV1Provider.id]: withLookupCheck(srd5eV1Provider)
    });
    const registered = defined(provider.encounterEntityDerivedCache, 'srd5e_v1 entity cache');

    expect(srd5eV1Provider.encounterEntityDerivedCache).toBe(srd5eCreatureDerivedCache);
    expect(registered({ blueprintRef: creature, moduleState: wolf(), lookup })).toMatchObject({
      defense: { armorClass: 12 }
    });
    expect(() => registered({ blueprintRef: creature, moduleState: wolf(), lookup: {} })).toThrow(
      /Invalid lookup for advancement-derived-state provider srd5e_v1/
    );
  });
});
