import { describe, expectTypeOf, it } from 'vitest';
import { expect } from '../../support/expect.js';
import { builtInAdvancementProviders } from '#composition/advancement-providers.js';
import { resolveAdvancementDerivedStateProviderFrom } from '#domains/actors/advancement/provider-registry.js';
import { dnd5eSrdV1Provider, type Dnd5eSrdLookup } from '#plugins/dnd5e-srd-v1/index.js';
import type {
  AdvancementDerivedStateLookup,
  AdvancementDerivedStateProvider
} from '#domains/actors/advancement/types.js';
import { defined } from '../../support/defined.js';

describe('dnd5eSrdV1Provider', () => {
  it('is typed by its own lookup, which cannot be widened to an untyped one', () => {
    expectTypeOf(dnd5eSrdV1Provider).toEqualTypeOf<
      AdvancementDerivedStateProvider<Dnd5eSrdLookup>
    >();
    expectTypeOf<AdvancementDerivedStateProvider<Dnd5eSrdLookup>>().not.toExtend<
      AdvancementDerivedStateProvider<AdvancementDerivedStateLookup>
    >();
  });

  it('compiles canonical advancement into typed outputs and a compatibility cache', () => {
    const compiled = dnd5eSrdV1Provider.compile({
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

  it('derives Fighter defense, attack bonus and feature resources, with zero default check and save totals', () => {
    const compiled = dnd5eSrdV1Provider.compile({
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
        default: {
          total: 0
        }
      },
      saves: {
        default: {
          total: 0
        }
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

  it('derives Cleric spell slots, spellcasting modifiers and armor class, with zero default check and save totals', () => {
    const compiled = dnd5eSrdV1Provider.compile({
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
        default: {
          total: 0
        }
      },
      saves: {
        default: {
          total: 0
        }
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

  it('materializes bounded origin grants and dwarven toughness from the dnd5e-basic sheet', () => {
    const compiled = dnd5eSrdV1Provider.compile({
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
    const provider = resolveAdvancementDerivedStateProviderFrom(
      'dnd5e_srd_v1',
      builtInAdvancementProviders
    );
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
      /Invalid lookup for advancement-derived-state provider dnd5e_srd_v1:[\s\S]*resolveGrantedAccess must be a function/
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
