import { describe, expectTypeOf, it } from 'vitest';
import { expect, defined } from '@storywarden/shared/testing';
import {
  resolveAdvancementDerivedStateProviderFrom,
  withLookupCheck,
  type AdvancementDerivedStateLookup,
  type AdvancementDerivedStateProvider
} from '@storywarden/characters';
import type { Srd5eLookup } from './lookup';
import { srd5eV1Provider } from './provider';

describe('srd5eV1Provider', () => {
  it('is typed by its own lookup, which cannot be widened to an untyped one', () => {
    expectTypeOf(srd5eV1Provider).toEqualTypeOf<AdvancementDerivedStateProvider<Srd5eLookup>>();
    expectTypeOf<AdvancementDerivedStateProvider<Srd5eLookup>>().not.toExtend<
      AdvancementDerivedStateProvider<AdvancementDerivedStateLookup>
    >();
  });

  it('compiles canonical advancement into typed outputs and a compatibility cache', () => {
    const compiled = srd5eV1Provider.compile({
      characterId: 'pc_1',
      sheetVersion: 3,
      moduleSheet: {
        mechanics: {
          advancement: {
            tracks: [
              {
                trackId: 'class_progression',
                rank: 3,
                selections: [{ kind: 'subclass_option', id: 'champion' }],
                breakpointIds: []
              }
            ]
          }
        }
      },
      config: {
        canonicalAdvancementPath: '/mechanics/advancement'
      },
      lookup: {
        resolveTrackRef: () => ({ kind: 'class', id: 'fighter' }),
        resolveNumericScale: ({ scaleId, rank }) => {
          if (scaleId === 'proficiency_bonus' && rank === 3) {
            return 2;
          }

          return 0;
        },
        resolveGrantedAccess: () => [
          { kind: 'feature', id: 'fighting_style' },
          { kind: 'feature', id: 'second_wind' },
          { kind: 'feature', id: 'action_surge' },
          { kind: 'feature', id: 'improved_critical' }
        ]
      }
    });

    expect(compiled.advancementState).toEqual({
      tracks: [
        {
          trackId: 'class_progression',
          rank: 3,
          selections: [{ kind: 'subclass_option', id: 'champion' }],
          breakpointIds: []
        }
      ]
    });
    expect(compiled.document.outputs).toEqual(
      expect.arrayContaining([
        { kind: 'numeric_value', id: 'proficiency_bonus', value: 2 },
        { kind: 'resource_ceiling', id: 'hit_dice', value: 3 },
        {
          kind: 'access_ref',
          id: 'granted_feature',
          ref: { kind: 'feature', id: 'improved_critical' }
        }
      ])
    );
    expect(
      compiled.document.outputs.find(
        (output) => output.kind === 'access_ref' && output.id === 'prepared_spell'
      )
    ).toBeUndefined();
    expect(compiled.derivedCacheView).toMatchObject({
      progression: {
        totalLevel: 3,
        proficiencyBonus: 2
      },
      resources: {
        hitDiceMax: 3
      }
    });
  });

  it('derives Fighter defense, attack bonus, feature resources, and check and save totals', () => {
    const compiled = srd5eV1Provider.compile({
      characterId: 'pc_fighter',
      sheetVersion: 1,
      moduleSheet: {
        identity: {
          className: 'Fighter'
        },
        mechanics: {
          level: 3,
          advancement: {
            tracks: [
              {
                trackId: 'class_progression',
                rank: 3,
                selections: [{ kind: 'subclass', id: 'champion' }],
                breakpointIds: []
              }
            ]
          },
          abilities: {
            strength: 17,
            dexterity: 13,
            constitution: 15,
            intelligence: 8,
            wisdom: 12,
            charisma: 10
          },
          equipped: {
            armor: 'chain_mail',
            shield: null,
            weapons: ['greatsword']
          },
          skillProficiencies: {
            class: ['perception', 'survival'],
            background: ['athletics', 'intimidation']
          }
        }
      },
      config: {
        canonicalAdvancementPath: '/mechanics/advancement'
      },
      lookup: {
        resolveTrackRef: () => ({ kind: 'class', id: 'fighter' }),
        resolveNumericScale: () => 2,
        resolveGrantedAccess: () => []
      }
    });

    expect(compiled.derivedCacheView).toMatchObject({
      defense: {
        hitPointsMax: 28,
        armorClass: 16
      },
      resources: {
        hitDiceMax: 3,
        secondWindMax: 2,
        actionSurgeMax: 1,
        channelDivinityMax: 0,
        spellSlots: {
          1: 0,
          2: 0
        }
      },
      checks: {
        strength: { total: 3 },
        dexterity: { total: 1 },
        constitution: { total: 2 },
        intelligence: { total: -1 },
        wisdom: { total: 1 },
        charisma: { total: 0 }
      },
      saves: {
        strength: { total: 5 },
        dexterity: { total: 1 },
        constitution: { total: 4 },
        intelligence: { total: -1 },
        wisdom: { total: 1 },
        charisma: { total: 0 }
      },
      attacks: {
        default: {
          hitBonus: 5
        }
      },
      spellcasting: {
        spellAttackModifier: 0,
        spellSaveDc: 0
      }
    });
  });

  it('derives Cleric spell slots, spellcasting modifiers, armor class, and check and save totals', () => {
    const compiled = srd5eV1Provider.compile({
      characterId: 'pc_cleric',
      sheetVersion: 1,
      moduleSheet: {
        identity: {
          className: 'Cleric'
        },
        mechanics: {
          level: 3,
          advancement: {
            tracks: [
              {
                trackId: 'class_progression',
                rank: 3,
                selections: [{ kind: 'subclass', id: 'life_domain' }],
                breakpointIds: []
              }
            ]
          },
          abilities: {
            strength: 14,
            dexterity: 8,
            constitution: 14,
            intelligence: 10,
            wisdom: 17,
            charisma: 12
          },
          equipped: {
            armor: 'chain_shirt',
            shield: 'shield',
            weapons: ['mace']
          }
        }
      },
      config: {
        canonicalAdvancementPath: '/mechanics/advancement'
      },
      lookup: {
        resolveTrackRef: () => ({ kind: 'class', id: 'cleric' }),
        resolveNumericScale: () => 2,
        resolveGrantedAccess: () => []
      }
    });

    expect(compiled.derivedCacheView).toMatchObject({
      defense: {
        hitPointsMax: 24,
        armorClass: 14
      },
      resources: {
        hitDiceMax: 3,
        secondWindMax: 0,
        actionSurgeMax: 0,
        channelDivinityMax: 2,
        spellSlots: {
          1: 4,
          2: 2
        }
      },
      checks: {
        strength: { total: 2 },
        dexterity: { total: -1 },
        constitution: { total: 2 },
        intelligence: { total: 0 },
        wisdom: { total: 3 },
        charisma: { total: 1 }
      },
      saves: {
        strength: { total: 2 },
        dexterity: { total: -1 },
        constitution: { total: 2 },
        intelligence: { total: 0 },
        wisdom: { total: 5 },
        charisma: { total: 3 }
      },
      attacks: {
        default: {
          hitBonus: 4
        }
      },
      spellcasting: {
        spellAttackModifier: 5,
        spellSaveDc: 13
      }
    });
  });

  it("adds the proficiency bonus to a saving throw of the class's and a skill of the sheet's only", () => {
    const compile = (className: string, skillProficiencies?: Record<string, string[]>) =>
      srd5eV1Provider.compile({
        characterId: 'pc_1',
        sheetVersion: 1,
        moduleSheet: {
          identity: { className },
          mechanics: {
            advancement: { tracks: [{ trackId: 'class_progression', rank: 1 }] },
            abilities: {
              strength: 17,
              dexterity: 13,
              constitution: 15,
              intelligence: 8,
              wisdom: 12,
              charisma: 10
            },
            ...(skillProficiencies ? { skillProficiencies } : {})
          }
        },
        config: { canonicalAdvancementPath: '/mechanics/advancement' },
        lookup: {
          resolveTrackRef: () => ({ kind: 'class', id: 'fighter' }),
          resolveNumericScale: () => 2,
          resolveGrantedAccess: () => []
        }
      }).derivedCacheView;
    const fighter = compile('Fighter', {
      class: ['perception', 'survival'],
      background: ['athletics', 'intimidation']
    });

    // Strength (+3) is a Fighter saving throw, Wisdom (+1) is not.
    expect(fighter.saves).toMatchObject({ strength: { total: 5 }, wisdom: { total: 1 } });
    // Athletics (Strength +3) and Perception (Wisdom +1) are proficient; Acrobatics (Dexterity
    // +1) and Arcana (Intelligence -1) are not.
    expect(fighter.skills).toMatchObject({
      athletics: { total: 5 },
      perception: { total: 3 },
      acrobatics: { total: 1 },
      arcana: { total: -1 }
    });
    expect(Object.keys(fighter.skills as Record<string, unknown>)).toHaveLength(18);
    // A Cleric is proficient in Wisdom and Charisma saves; a sheet without skill proficiencies
    // has none.
    expect(compile('Cleric').saves).toMatchObject({
      strength: { total: 3 },
      wisdom: { total: 3 },
      charisma: { total: 2 }
    });
    expect(compile('Cleric').skills).toMatchObject({ athletics: { total: 3 } });
  });

  it('compiles as version 2, so startup compiles again the state an earlier version stored', () => {
    // Version 1 wrote `checks.default` and `saves.default` zeroes; version 2 writes totals per
    // ability and skill. A sheet stored before skill proficiencies existed still compiles, with
    // none.
    const compiled = srd5eV1Provider.compile({
      characterId: 'pc_1',
      sheetVersion: 1,
      moduleSheet: {
        identity: { className: 'Cleric' },
        mechanics: {
          advancement: { tracks: [{ trackId: 'class_progression', rank: 1 }] },
          abilities: { intelligence: 10, wisdom: 17 }
        }
      },
      config: { canonicalAdvancementPath: '/mechanics/advancement' },
      lookup: {
        resolveTrackRef: () => ({ kind: 'class', id: 'cleric' }),
        resolveNumericScale: () => 2,
        resolveGrantedAccess: () => []
      }
    });

    expect(srd5eV1Provider.version).toBe('2');
    expect(compiled.document.providerVersion).toBe('2');
    expect(compiled.derivedCacheView).toMatchObject({
      saves: { wisdom: { total: 5 } },
      skills: { religion: { total: 0 }, insight: { total: 3 } }
    });
    expect(compiled.derivedCacheView).not.toHaveProperty('checks.default');
  });

  it('materializes bounded origin grants and dwarven toughness from the srd5e-basic sheet', () => {
    const compiled = srd5eV1Provider.compile({
      characterId: 'pc_dwarf_cleric',
      sheetVersion: 1,
      moduleSheet: {
        identity: {
          className: 'Cleric',
          species: 'Dwarf',
          background: 'Acolyte'
        },
        mechanics: {
          level: 3,
          advancement: {
            tracks: [
              {
                trackId: 'class_progression',
                rank: 3,
                selections: [{ kind: 'subclass', id: 'life_domain' }],
                breakpointIds: []
              }
            ]
          },
          abilities: {
            strength: 14,
            dexterity: 8,
            constitution: 14,
            intelligence: 10,
            wisdom: 17,
            charisma: 12
          },
          equipped: {
            armor: 'chain_shirt',
            shield: 'shield',
            weapons: ['mace']
          }
        }
      },
      config: {
        canonicalAdvancementPath: '/mechanics/advancement'
      },
      lookup: {
        resolveTrackRef: () => ({ kind: 'class', id: 'cleric' }),
        resolveNumericScale: () => 2,
        resolveGrantedAccess: () => []
      }
    });

    expect(compiled.document.outputs).toEqual(
      expect.arrayContaining([
        {
          kind: 'access_ref',
          id: 'granted_feature',
          ref: { kind: 'feature', id: 'dwarven_toughness' }
        },
        {
          kind: 'access_ref',
          id: 'granted_feature',
          ref: { kind: 'feature', id: 'dwarven_resilience' }
        },
        {
          kind: 'access_ref',
          id: 'granted_feature',
          ref: { kind: 'feat', id: 'magic_initiate_cleric' }
        }
      ])
    );
    expect(compiled.derivedCacheView).toMatchObject({
      defense: {
        hitPointsMax: 27
      },
      access: {
        grantedFeatures: expect.arrayContaining([
          { kind: 'feature', id: 'dwarven_toughness' },
          { kind: 'feature', id: 'dwarven_resilience' },
          { kind: 'feat', id: 'magic_initiate_cleric' }
        ])
      }
    });
  });

  it('checks a lookup passed through the provider registry before compiling', () => {
    // Registered the way game-systems registers its built-in providers.
    const provider = resolveAdvancementDerivedStateProviderFrom('srd5e_v1', {
      [srd5eV1Provider.id]: withLookupCheck(srd5eV1Provider)
    });
    const input = {
      characterId: 'pc_1',
      sheetVersion: 1,
      moduleSheet: {
        identity: { className: 'Cleric' },
        mechanics: {
          advancement: {
            tracks: [{ trackId: 'class_progression', rank: 1, selections: [], breakpointIds: [] }]
          }
        }
      },
      config: { canonicalAdvancementPath: '/mechanics/advancement' }
    };

    expect(() =>
      provider.compile({
        ...input,
        lookup: {
          resolveTrackRef: () => ({ kind: 'class', id: 'cleric' }),
          resolveNumericScale: () => 2
        }
      })
    ).toThrow(
      /Invalid lookup for advancement-derived-state provider srd5e_v1:[\s\S]*resolveGrantedAccess must be a function/
    );

    const compiled = provider.compile({
      ...input,
      lookup: defined(provider.createDefaultLookup?.(), 'default lookup')
    });

    expect(compiled.document.outputs).toContainEqual({
      kind: 'numeric_value',
      id: 'proficiency_bonus',
      value: 2
    });
  });
});
