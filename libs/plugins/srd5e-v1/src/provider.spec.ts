import { describe, expectTypeOf, it } from 'vitest';
import { expect, defined } from '@storywarden/shared/testing';
import {
  resolveAdvancementDerivedStateProviderFrom,
  withLookupCheck,
  type AdvancementDerivedStateLookup,
  type AdvancementDerivedStateProvider,
  type DerivedRuntimeCollectionsView
} from '@storywarden/characters';
import { createSrd5eV1Lookup, type Srd5eLookup } from './lookup';
import { srd5eV1Provider } from './provider';
import { testCompendium } from './testing/compendium';

const lookup = createSrd5eV1Lookup(testCompendium);

type SheetInput = {
  className?: string;
  species?: string;
  background?: string;
  level?: number;
  subclass?: string;
  abilities?: Record<string, number>;
  equipped?: { armor?: string | null; shield?: string | null; weapons?: string[] };
  skillProficiencies?: Record<string, string[]>;
  preparedSpells?: string[];
};

const fighterAbilities = {
  strength: 17,
  dexterity: 13,
  constitution: 15,
  intelligence: 8,
  wisdom: 12,
  charisma: 10
};
const clericAbilities = {
  strength: 14,
  dexterity: 8,
  constitution: 14,
  intelligence: 10,
  wisdom: 17,
  charisma: 12
};

/** An srd5e-basic sheet with the parts the input names. */
function sheet(input: SheetInput): Record<string, unknown> {
  const level = input.level ?? 3;

  return {
    identity: {
      ...(input.className ? { className: input.className } : {}),
      ...(input.species ? { species: input.species } : {}),
      ...(input.background ? { background: input.background } : {})
    },
    mechanics: {
      level,
      advancement: {
        tracks: [
          {
            trackId: 'class_progression',
            rank: level,
            selections: input.subclass ? [{ kind: 'subclass', id: input.subclass }] : [],
            breakpointIds: []
          }
        ]
      },
      abilities: input.abilities ?? fighterAbilities,
      equipped: { armor: null, shield: null, weapons: [], ...input.equipped },
      ...(input.skillProficiencies ? { skillProficiencies: input.skillProficiencies } : {}),
      preparedSpells: input.preparedSpells ?? []
    }
  };
}

function compile(
  moduleSheet: Record<string, unknown>,
  options: { lookup?: Srd5eLookup; runtimeCollections?: DerivedRuntimeCollectionsView } = {}
) {
  return srd5eV1Provider.compile({
    characterId: 'pc_1',
    sheetVersion: 1,
    moduleSheet,
    config: { canonicalAdvancementPath: '/mechanics/advancement' },
    lookup: options.lookup ?? lookup,
    runtimeCollections: options.runtimeCollections
  });
}

const derived = (input: SheetInput) => compile(sheet(input)).derivedCacheView;

describe('srd5eV1Provider', () => {
  it('is typed by its own lookup, which cannot be widened to an untyped one', () => {
    expectTypeOf(srd5eV1Provider).toEqualTypeOf<AdvancementDerivedStateProvider<Srd5eLookup>>();
    expectTypeOf<AdvancementDerivedStateProvider<Srd5eLookup>>().not.toExtend<
      AdvancementDerivedStateProvider<AdvancementDerivedStateLookup>
    >();
  });

  it('compiles canonical advancement into typed outputs, with the track of a subclass as its class', () => {
    const compiled = compile(
      sheet({
        className: 'Cleric',
        species: 'Dwarf',
        background: 'Acolyte',
        subclass: 'life_domain'
      })
    );

    expect(compiled.providerAdvancementView.tracks[0]?.trackRef).toEqual({
      kind: 'class',
      id: 'cleric'
    });
    expect(compiled.document.outputs).toEqual([
      { kind: 'numeric_value', id: 'proficiency_bonus', value: 2 },
      { kind: 'resource_ceiling', id: 'hit_dice', value: 3 },
      ...[
        ...[
          'guidance',
          'light',
          'bane',
          'bless',
          'command',
          'cure_wounds',
          'guiding_bolt',
          'healing_word',
          'shield_of_faith',
          'aid',
          'lesser_restoration'
        ].map((id) => ({ kind: 'spell', id })),
        { kind: 'feature', id: 'dwarven_resilience' },
        { kind: 'feature', id: 'dwarven_toughness' },
        { kind: 'feat', id: 'magic_initiate' }
      ].map((ref) => ({ kind: 'access_ref', id: 'granted_feature', ref }))
    ]);
    expect(
      compile(sheet({ className: 'Fighter', level: 1 })).providerAdvancementView.tracks[0]?.trackRef
    ).toEqual({ kind: 'advancement_track', id: 'class_progression' });
  });

  it("derives a Fighter's hit points, armor class, attack, feature uses, and check and save totals", () => {
    expect(
      derived({
        className: 'Fighter',
        species: 'Human',
        background: 'Soldier',
        subclass: 'champion',
        equipped: { armor: 'chain_mail', weapons: ['greatsword'] }
      })
    ).toMatchObject({
      progression: { totalLevel: 3, proficiencyBonus: 2 },
      // 10 + 2 at level 1, then 6 + 2 at levels 2 and 3. Chain Mail is a flat 16.
      defense: { hitPointsMax: 28, armorClass: 16 },
      resources: {
        hitDiceMax: 3,
        featureUses: { second_wind: 2, action_surge: 1 },
        spellSlots: {}
      },
      checks: { strength: { total: 3 }, intelligence: { total: -1 } },
      saves: { strength: { total: 5 }, constitution: { total: 4 }, wisdom: { total: 1 } },
      // Strength +3 and the proficiency bonus, for a martial weapon.
      attacks: { greatsword: { hitBonus: 5 } },
      spellcasting: { spellAttackModifier: 0, spellSaveDc: 0 },
      access: {
        grantedFeatures: [
          { kind: 'feature', id: 'human_skillful' },
          { kind: 'feat', id: 'savage_attacker' }
        ]
      }
    });
  });

  it("derives a Cleric's spell slots, spellcasting, Channel Divinity, armor class and attack", () => {
    expect(
      derived({
        className: 'Cleric',
        species: 'Dwarf',
        abilities: clericAbilities,
        equipped: { armor: 'chain_shirt', shield: 'shield', weapons: ['mace'] }
      })
    ).toMatchObject({
      // 8 + 2, then 5 + 2 twice, and Dwarven Toughness's 1 per level.
      defense: { hitPointsMax: 27, armorClass: 14 },
      resources: {
        featureUses: { channel_divinity: 2 },
        spellSlots: { 1: 4, 2: 2 }
      },
      saves: { wisdom: { total: 5 }, charisma: { total: 3 }, strength: { total: 2 } },
      attacks: { mace: { hitBonus: 4 } },
      spellcasting: { spellAttackModifier: 5, spellSaveDc: 13 }
    });
    expect(
      derived({ className: 'Cleric', level: 1, abilities: clericAbilities }).resources
    ).toEqual({ hitDiceMax: 1, featureUses: {}, spellSlots: { 1: 2 } });
  });

  it('adds Dexterity to light armor in full, to medium armor up to 2, and not to heavy armor', () => {
    const armorClassOf = (equipped: SheetInput['equipped'], dexterity: number) =>
      (
        derived({
          className: 'Fighter',
          abilities: { ...fighterAbilities, dexterity },
          equipped
        }).defense as Record<string, unknown>
      ).armorClass;

    // Leather Armor: 11 + Dexterity 16 (+3); with a Shield, 2 more.
    expect(armorClassOf({ armor: 'leather_armor' }, 16)).toBe(14);
    expect(armorClassOf({ armor: 'leather_armor', shield: 'shield' }, 16)).toBe(16);
    // Chain Shirt: 13 + Dexterity, at most 2.
    expect(armorClassOf({ armor: 'chain_shirt' }, 16)).toBe(15);
    // Chain Mail: 16, without the Dexterity penalty of 8 (-1).
    expect(armorClassOf({ armor: 'chain_mail' }, 8)).toBe(16);
    // No armor: 10 + Dexterity.
    expect(armorClassOf({}, 14)).toBe(12);
  });

  it('gives a shield its bonus only to a class with shield training', () => {
    expect(
      derived({ className: 'Scholar', level: 1, equipped: { shield: 'shield' } }).defense
    ).toMatchObject({ armorClass: 11 });
  });

  it('bases a melee attack on Strength, a ranged one on Dexterity, and a finesse one on the better', () => {
    const attacks = (abilities: Record<string, number>, className = 'Fighter') =>
      derived({
        className,
        abilities: { ...fighterAbilities, ...abilities },
        equipped: { weapons: ['greatsword', 'longbow', 'rapier'] }
      }).attacks;

    // Strength 17 (+3), Dexterity 13 (+1), and the Fighter's proficiency bonus with each.
    expect(attacks({})).toEqual({
      greatsword: { hitBonus: 5 },
      longbow: { hitBonus: 3 },
      rapier: { hitBonus: 5 }
    });
    // Strength 8 (-1), Dexterity 16 (+3).
    expect(attacks({ strength: 8, dexterity: 16 })).toEqual({
      greatsword: { hitBonus: 1 },
      longbow: { hitBonus: 5 },
      rapier: { hitBonus: 5 }
    });
    // A Cleric is proficient with Simple weapons only, so it adds no bonus to Martial ones.
    expect(attacks({ strength: 8, dexterity: 16 }, 'Cleric')).toEqual({
      greatsword: { hitBonus: -1 },
      longbow: { hitBonus: 3 },
      rapier: { hitBonus: 3 }
    });
  });

  it("reads the equipped items from the character's owned items, not the sheet", () => {
    const owned = (id: string, assignmentKey: string) => ({
      itemRef: { kind: 'item', id },
      location: 'equipped',
      assignmentKey
    });
    const compiled = compile(
      sheet({ className: 'Fighter', equipped: { armor: 'chain_mail', weapons: ['greatsword'] } }),
      {
        runtimeCollections: {
          ownedItems: [
            owned('leather_armor', 'armor'),
            owned('longbow', 'weapon'),
            owned('rapier', 'weapon'),
            { itemRef: { kind: 'item', id: 'mace' }, location: 'carried' }
          ],
          preparedPowerRefs: []
        }
      }
    );

    expect(compiled.derivedCacheView).toMatchObject({
      defense: { armorClass: 12 },
      attacks: { longbow: { hitBonus: 3 }, rapier: { hitBonus: 5 } }
    });
    expect(Object.keys(compiled.derivedCacheView.attacks as object)).toEqual(['longbow', 'rapier']);
  });

  it('gives a character with nothing equipped no armor, shield or weapon, whatever its sheet names', () => {
    // The starter Fighter's sheet names Chain Mail and a Greatsword.
    const fighter = sheet({
      className: 'Fighter',
      equipped: { armor: 'chain_mail', shield: 'shield', weapons: ['greatsword'] }
    });
    const carried = (id: string) => ({ itemRef: { kind: 'item', id }, location: 'carried' });

    for (const ownedItems of [
      [],
      [carried('chain_mail'), carried('shield'), carried('greatsword')]
    ]) {
      const { derivedCacheView } = compile(fighter, {
        runtimeCollections: { ownedItems, preparedPowerRefs: [] }
      });

      // 10 and Dexterity 13 (+1), with no armor and no shield.
      expect(derivedCacheView).toMatchObject({ defense: { armorClass: 11 } });
      expect(derivedCacheView.attacks).toEqual({});
    }
  });

  it("prepares only the spells of the character's collection, and none when it has none prepared", () => {
    const cleric = sheet({
      className: 'Cleric',
      abilities: clericAbilities,
      preparedSpells: ['bless', 'cure_wounds', 'guiding_bolt']
    });
    const preparedSpells = (preparedPowerRefs: Array<{ kind: string; id: string }>) =>
      compile(cleric, { runtimeCollections: { ownedItems: [], preparedPowerRefs } })
        .derivedCacheView.spellcasting;

    expect(preparedSpells([])).toMatchObject({ preparedSpells: [] });
    expect(
      preparedSpells([
        { kind: 'spell', id: 'bane' },
        { kind: 'feat', id: 'magic_initiate' }
      ])
    ).toMatchObject({ preparedSpells: ['bane'] });
  });

  it("reads the sheet's equipment and prepared spells when no collection is passed, as a new character's first compile does", () => {
    expect(
      derived({
        className: 'Cleric',
        abilities: clericAbilities,
        equipped: { armor: 'chain_shirt', shield: 'shield', weapons: ['mace'] },
        preparedSpells: ['bless', 'cure_wounds']
      })
    ).toMatchObject({
      // Chain Shirt 13, Dexterity 8 (-1), and the Shield's 2.
      defense: { armorClass: 14 },
      attacks: { mace: { hitBonus: 4 } },
      spellcasting: { preparedSpells: ['bless', 'cure_wounds'] }
    });
  });

  it('keeps the spells a level 3 Life Domain Cleric always has prepared, each once, after the ones its collection prepares', () => {
    const lifeDomainCleric = sheet({
      className: 'Cleric',
      subclass: 'life_domain',
      abilities: clericAbilities
    });
    const preparedSpells = (ids: string[]) =>
      compile(lifeDomainCleric, {
        runtimeCollections: {
          ownedItems: [],
          preparedPowerRefs: ids.map((id) => ({ kind: 'spell', id }))
        }
      }).derivedCacheView.spellcasting;

    // Bless was unprepared, and stays prepared.
    expect(
      preparedSpells(['aid', 'cure_wounds', 'guiding_bolt', 'lesser_restoration'])
    ).toMatchObject({
      preparedSpells: ['aid', 'cure_wounds', 'guiding_bolt', 'lesser_restoration', 'bless']
    });
    // None was ever prepared, as for a Cleric who reached level 3 through advancement.
    expect(preparedSpells([])).toMatchObject({
      preparedSpells: ['aid', 'bless', 'cure_wounds', 'lesser_restoration']
    });
    // All four prepared: each once, in the collection's order.
    expect(
      preparedSpells(['aid', 'bane', 'bless', 'cure_wounds', 'lesser_restoration'])
    ).toMatchObject({
      preparedSpells: ['aid', 'bane', 'bless', 'cure_wounds', 'lesser_restoration']
    });
  });

  it('gives a level 1 or 2 Cleric, and a level 3 Cleric without the Life Domain, only the spells its collection prepares', () => {
    const runtimeCollections = {
      ownedItems: [],
      preparedPowerRefs: [{ kind: 'spell', id: 'bane' }]
    };

    for (const input of [
      { level: 1, subclass: 'life_domain' },
      { level: 2, subclass: 'life_domain' },
      { level: 3 }
    ]) {
      const cleric = sheet({ className: 'Cleric', abilities: clericAbilities, ...input });

      expect(compile(cleric, { runtimeCollections }).derivedCacheView.spellcasting).toMatchObject({
        preparedSpells: ['bane']
      });
    }
  });

  it("adds the Life Domain spells to the sheet's prepared spells when no collection is passed", () => {
    expect(
      derived({
        className: 'Cleric',
        subclass: 'life_domain',
        abilities: clericAbilities,
        preparedSpells: ['bless', 'guiding_bolt']
      }).spellcasting
    ).toMatchObject({
      preparedSpells: ['bless', 'guiding_bolt', 'aid', 'cure_wounds', 'lesser_restoration']
    });
  });

  it("adds the proficiency bonus to a saving throw of the class's and a skill of the sheet's only", () => {
    const fighter = derived({
      className: 'Fighter',
      level: 1,
      skillProficiencies: { class: ['perception', 'survival'], background: ['athletics'] }
    });

    // Athletics (Strength +3) and Perception (Wisdom +1) are proficient; Acrobatics (Dexterity
    // +1) and Arcana (Intelligence -1) are not.
    expect(fighter.skills).toMatchObject({
      athletics: { total: 5 },
      perception: { total: 3 },
      acrobatics: { total: 1 },
      arcana: { total: -1 }
    });
    // One total for each skill the compendium holds.
    expect(Object.keys(fighter.skills as object)).toHaveLength(8);
    expect(fighter.saves).toMatchObject({ strength: { total: 5 }, wisdom: { total: 1 } });
  });

  it('compiles a sheet that names no class, species or equipment without what they give', () => {
    expect(derived({ level: 0, abilities: { dexterity: 14 } })).toMatchObject({
      progression: { totalLevel: 0, proficiencyBonus: 0 },
      defense: { hitPointsMax: 0, armorClass: 12 },
      resources: { hitDiceMax: 0, featureUses: {}, spellSlots: {} },
      saves: { dexterity: { total: 2 } },
      attacks: {},
      access: { grantedFeatures: [] }
    });
  });

  it('refuses a class, species, background, subclass, item or skill the compendium lacks', () => {
    const fighter = { className: 'Fighter' };

    expect(() => derived({ className: 'Wizard' })).toThrow(
      `The module's compendium has no class "Wizard"`
    );
    expect(() => derived({ ...fighter, species: 'Elf' })).toThrow(
      `The module's compendium has no species "Elf"`
    );
    expect(() => derived({ ...fighter, background: 'Noble' })).toThrow(
      `The module's compendium has no background "Noble"`
    );
    expect(() => derived({ ...fighter, subclass: 'battle_master' })).toThrow(
      `The module's compendium has no subclass "battle_master"`
    );
    expect(() => derived({ ...fighter, equipped: { weapons: ['longsword'] } })).toThrow(
      `The module's compendium has no item "longsword"`
    );
    expect(() => derived({ ...fighter, equipped: { armor: 'plate_armor' } })).toThrow(
      `The module's compendium has no item "plate_armor"`
    );
    expect(() => derived({ ...fighter, skillProficiencies: { class: ['lockpicking'] } })).toThrow(
      `The module's compendium has no skill "lockpicking"`
    );
  });

  it("refuses an item in a slot it does not fit, and a sheet's level the class table lacks", () => {
    expect(() => derived({ className: 'Fighter', equipped: { armor: 'longbow' } })).toThrow(
      `The item "longbow" of the module's compendium is not armor`
    );
    expect(() => derived({ className: 'Fighter', equipped: { shield: 'leather_armor' } })).toThrow(
      `The item "leather_armor" of the module's compendium is not a shield`
    );
    expect(() => derived({ className: 'Fighter', equipped: { weapons: ['torch'] } })).toThrow(
      `The item "torch" of the module's compendium is not a weapon`
    );
    expect(() => derived({ className: 'Scholar', level: 2 })).toThrow(
      `The sheet's level 2 is beyond the table of class "scholar" (levels 1)`
    );
  });

  it('refuses a record whose data lacks what the provider reads', () => {
    const withoutTable = testCompendium.map((record) =>
      record.id === 'fighter' ? { ...record, data: { hitDie: 'd10' } } : record
    );

    expect(() =>
      compile(sheet({ className: 'Fighter' }), { lookup: createSrd5eV1Lookup(withoutTable) })
    ).toThrow(
      /The class "fighter" of the module's compendium lacks data the srd5e_v1 provider reads:[\s\S]*savingThrowProficiencies[\s\S]*levels/
    );
  });

  it('compiles as version 5, so startup compiles again the state an earlier version stored', () => {
    // Version 2 wrote one `attacks.default` bonus; version 3 writes one per equipped weapon,
    // version 4 reads the weapons from the owned collection alone when one is passed, and version
    // 5 adds the spells a feature always has prepared to the prepared spells.
    const compiled = compile(sheet({ className: 'Fighter', equipped: { weapons: ['mace'] } }));

    expect(srd5eV1Provider.version).toBe('5');
    expect(compiled.document.providerVersion).toBe('5');
    expect(compiled.derivedCacheView).toMatchObject({ attacks: { mace: { hitBonus: 5 } } });
    expect(compiled.derivedCacheView).not.toHaveProperty('attacks.default');
  });

  it('checks a lookup passed through the provider registry, and builds one from a compendium', () => {
    // Registered the way game-systems registers its built-in providers.
    const provider = resolveAdvancementDerivedStateProviderFrom('srd5e_v1', {
      [srd5eV1Provider.id]: withLookupCheck(srd5eV1Provider)
    });
    const input = {
      characterId: 'pc_1',
      sheetVersion: 1,
      moduleSheet: sheet({ className: 'Cleric', level: 1 }),
      config: { canonicalAdvancementPath: '/mechanics/advancement' }
    };
    const withoutSkills = Object.fromEntries(
      Object.entries(lookup).filter(([name]) => name !== 'skills')
    );

    expect(() => provider.compile({ ...input, lookup: withoutSkills })).toThrow(
      /Invalid lookup for advancement-derived-state provider srd5e_v1:[\s\S]*skills must be a function/
    );

    const compiled = provider.compile({
      ...input,
      lookup: defined(provider.createLookup?.(testCompendium), 'srd5e_v1 lookup')
    });

    expect(compiled.document.outputs).toContainEqual({
      kind: 'numeric_value',
      id: 'proficiency_bonus',
      value: 2
    });
  });
});
