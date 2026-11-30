import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import {
  compileSrd5eBasicSheet,
  compileStarterDerivedCache,
  readStarterTemplate,
  recordData
} from '../../testing/srd5e-basic';

// The srd5e_v1 provider on srd5e-basic's own compendium: every number below is the SRD 5.2.1's.

type Equipped = { armor?: string | null; shield?: string | null; weapons?: string[] };

/** The starter Fighter, with other abilities, equipment or identity where given. */
function fighterWith(input: {
  abilities?: Record<string, number>;
  equipped?: Equipped;
  identity?: Record<string, string>;
}) {
  const template = readStarterTemplate('ironvale-fighter.yaml');
  const mechanics = template.mechanics as Record<string, unknown>;

  return {
    ...template,
    identity: { ...(template.identity as Record<string, unknown>), ...input.identity },
    mechanics: {
      ...mechanics,
      abilities: { ...(mechanics.abilities as Record<string, unknown>), ...input.abilities },
      equipped: { armor: null, shield: null, weapons: [], ...input.equipped }
    }
  };
}

const derivedOf = (input: Parameters<typeof fighterWith>[0]) =>
  compileSrd5eBasicSheet(fighterWith(input)).derivedCacheView;

const armorClassOf = (equipped: Equipped, dexterity: number) =>
  (derivedOf({ equipped, abilities: { dexterity } }).defense as Record<string, unknown>).armorClass;

describe('srd5e-basic derived state', () => {
  it('compiles the starter characters from the compendium', () => {
    expect(compileStarterDerivedCache('ironvale-fighter.yaml').derivedCache).toMatchObject({
      progression: { totalLevel: 3, proficiencyBonus: 2 },
      defense: { hitPointsMax: 28, armorClass: 16 },
      resources: {
        hitDiceMax: 3,
        featureUses: { second_wind: 2, action_surge: 1 },
        spellSlots: {}
      },
      attacks: { greatsword: { hitBonus: 5 } }
    });
    expect(compileStarterDerivedCache('briarbridge-cleric.yaml').derivedCache).toMatchObject({
      progression: { totalLevel: 3, proficiencyBonus: 2 },
      // 8 + 2, 5 + 2 at levels 2 and 3, and Dwarven Toughness's 1 per level.
      defense: { hitPointsMax: 27, armorClass: 14 },
      resources: { featureUses: { channel_divinity: 2 }, spellSlots: { 1: 4, 2: 2 } },
      attacks: { mace: { hitBonus: 4 } },
      spellcasting: { spellAttackModifier: 5, spellSaveDc: 13 }
    });
  });

  it('gives each armor its SRD Armor Class, and a shield 2 more', () => {
    // Dexterity 16 (+3).
    expect(armorClassOf({ armor: 'leather_armor' }, 16)).toBe(14);
    expect(armorClassOf({ armor: 'studded_leather_armor' }, 16)).toBe(15);
    expect(armorClassOf({ armor: 'chain_shirt' }, 16)).toBe(15);
    expect(armorClassOf({ armor: 'chain_mail' }, 16)).toBe(16);
    expect(armorClassOf({ armor: 'leather_armor', shield: 'shield' }, 16)).toBe(16);
    expect(armorClassOf({ shield: 'shield' }, 16)).toBe(15);
    // Dexterity 8 (-1) lowers light and medium armor, not heavy armor.
    expect(armorClassOf({ armor: 'leather_armor' }, 8)).toBe(10);
    expect(armorClassOf({ armor: 'chain_shirt' }, 8)).toBe(12);
    expect(armorClassOf({ armor: 'chain_mail' }, 8)).toBe(16);
  });

  it('bases a ranged attack on Dexterity, a finesse one on the better ability, and a thrown melee one on Strength', () => {
    const weapons = ['longbow', 'shortbow', 'dagger', 'scimitar', 'shortsword', 'javelin', 'mace'];

    // Strength 17 (+3), Dexterity 13 (+1), and the Fighter's proficiency bonus with every weapon.
    expect(derivedOf({ equipped: { weapons } }).attacks).toEqual({
      longbow: { hitBonus: 3 },
      shortbow: { hitBonus: 3 },
      dagger: { hitBonus: 5 },
      scimitar: { hitBonus: 5 },
      shortsword: { hitBonus: 5 },
      javelin: { hitBonus: 5 },
      mace: { hitBonus: 5 }
    });
    // Strength 8 (-1), Dexterity 16 (+3).
    expect(
      derivedOf({ equipped: { weapons }, abilities: { strength: 8, dexterity: 16 } }).attacks
    ).toEqual({
      longbow: { hitBonus: 5 },
      shortbow: { hitBonus: 5 },
      dagger: { hitBonus: 5 },
      scimitar: { hitBonus: 5 },
      shortsword: { hitBonus: 5 },
      javelin: { hitBonus: 1 },
      mace: { hitBonus: 1 }
    });
  });

  it('adds the proficiency bonus to a Cleric attack with a Simple weapon only', () => {
    const cleric = readStarterTemplate('briarbridge-cleric.yaml');
    const mechanics = cleric.mechanics as Record<string, unknown>;
    const { attacks } = compileSrd5eBasicSheet({
      ...cleric,
      mechanics: {
        ...mechanics,
        equipped: { armor: null, shield: null, weapons: ['mace', 'shortbow', 'longbow'] }
      }
    }).derivedCacheView;

    // Strength 14 (+2) for the Mace, Dexterity 8 (-1) for the bows; the Longbow is Martial.
    expect(attacks).toEqual({
      mace: { hitBonus: 4 },
      shortbow: { hitBonus: 1 },
      longbow: { hitBonus: -1 }
    });
  });

  it('refuses a class, species, background or item the compendium lacks', () => {
    expect(() => derivedOf({ identity: { className: 'Wizard' } })).toThrow(
      `The module's compendium has no class "Wizard"`
    );
    expect(() => derivedOf({ identity: { species: 'Elf' } })).toThrow(
      `The module's compendium has no species "Elf"`
    );
    expect(() => derivedOf({ identity: { background: 'Noble' } })).toThrow(
      `The module's compendium has no background "Noble"`
    );
    expect(() => derivedOf({ equipped: { weapons: ['longsword'] } })).toThrow(
      `The module's compendium has no item "longsword"`
    );
    expect(() => derivedOf({ equipped: { armor: 'torch' } })).toThrow(
      `The item "torch" of the module's compendium is not armor`
    );
  });

  it('holds the SRD 5.2.1 class tables for levels 1 to 3', () => {
    expect(recordData('class', 'fighter')).toMatchObject({
      hitDie: 'd10',
      savingThrowProficiencies: ['strength', 'constitution'],
      weaponProficiencies: ['simple', 'martial'],
      armorTraining: ['light', 'medium', 'heavy', 'shield'],
      levels: [
        { level: 1, proficiencyBonus: 2, featureUses: { second_wind: 2 }, weaponMastery: 3 },
        {
          level: 2,
          proficiencyBonus: 2,
          featureUses: { second_wind: 2, action_surge: 1 },
          weaponMastery: 3
        },
        {
          level: 3,
          proficiencyBonus: 2,
          featureUses: { second_wind: 2, action_surge: 1 },
          weaponMastery: 3
        }
      ]
    });
    expect(recordData('class', 'cleric')).toMatchObject({
      hitDie: 'd8',
      savingThrowProficiencies: ['wisdom', 'charisma'],
      weaponProficiencies: ['simple'],
      armorTraining: ['light', 'medium', 'shield'],
      spellcastingAbility: 'wisdom',
      levels: [
        { level: 1, proficiencyBonus: 2, cantrips: 3, preparedSpells: 4, spellSlots: [2] },
        {
          level: 2,
          proficiencyBonus: 2,
          featureUses: { channel_divinity: 2 },
          cantrips: 3,
          preparedSpells: 5,
          spellSlots: [3]
        },
        {
          level: 3,
          proficiencyBonus: 2,
          featureUses: { channel_divinity: 2 },
          cantrips: 3,
          preparedSpells: 6,
          spellSlots: [4, 2]
        }
      ]
    });
  });
});
