import { getPointer } from '../../characters/json-pointer.js';
import { advancementStateSchema, type PackScopedRef } from '../../capabilities/types.js';
import type {
  AdvancementDerivedActorStateConfig,
  CompiledCharacterDerivedState,
  DerivedRuntimeCollectionsView,
  ProviderAdvancementView
} from '../types.js';
import {
  abilityModifier,
  armorClass,
  featureResources,
  hitPointsMax,
  spellSlots,
  spellcasting,
  sumTrackRanks,
  weaponHitBonus
} from './dnd5e-srd-v1/derived-values.js';
import { dedupeRefs, originGrantedAccess } from './dnd5e-srd-v1/granted-access.js';
import {
  abilitiesFromSheet,
  classNameFromSheet,
  preparedSpellIds,
  speciesIdFromSheet
} from './dnd5e-srd-v1/sheet-readers.js';

type Dnd5eSrdLookup = {
  resolveTrackRef(track: {
    trackId: string;
    rank?: number;
    selections: PackScopedRef[];
    breakpointIds: string[];
  }): PackScopedRef;
  resolveNumericScale(input: { scaleId: string; rank: number }): number;
  resolveGrantedAccess(input: {
    advancementState: ReturnType<typeof advancementStateSchema.parse>;
    providerAdvancementView: ProviderAdvancementView;
    moduleSheet?: Record<string, unknown>;
  }): PackScopedRef[];
};

export function createDnd5eSrdV1DefaultLookup() {
  const clericSpellIds = [
    'guidance',
    'light',
    'resistance',
    'sacred_flame',
    'spare_the_dying',
    'thaumaturgy',
    'bane',
    'bless',
    'command',
    'cure_wounds',
    'detect_magic',
    'guiding_bolt',
    'healing_word',
    'shield_of_faith',
    'aid',
    'hold_person',
    'lesser_restoration',
    'prayer_of_healing',
    'spiritual_weapon',
    'zone_of_truth'
  ];

  return {
    resolveTrackRef(track: {
      trackId: string;
      rank?: number;
      selections: PackScopedRef[];
      breakpointIds: string[];
    }): PackScopedRef {
      const subclassId = track.selections.find((selection) => selection.kind === 'subclass')?.id;

      if (subclassId === 'champion') {
        return { kind: 'class', id: 'fighter' };
      }

      if (subclassId === 'life_domain') {
        return { kind: 'class', id: 'cleric' };
      }

      return { kind: 'advancement_track', id: track.trackId };
    },
    resolveNumericScale({ scaleId, rank }: { scaleId: string; rank: number }) {
      return scaleId === 'proficiency_bonus' && rank >= 1 && rank <= 3 ? 2 : 0;
    },
    resolveGrantedAccess(input: {
      advancementState: ReturnType<typeof advancementStateSchema.parse>;
      providerAdvancementView: ProviderAdvancementView;
      moduleSheet?: Record<string, unknown>;
    }): PackScopedRef[] {
      if (classNameFromSheet(input.moduleSheet ?? {}) !== 'Cleric') {
        return [];
      }

      return clericSpellIds.map((id) => ({ kind: 'spell', id }));
    }
  };
}

export const dnd5eSrdV1Provider = {
  id: 'dnd5e_srd_v1',
  version: '1',
  createDefaultLookup: createDnd5eSrdV1DefaultLookup,
  compile(input: {
    characterId: string;
    sheetVersion: number;
    moduleSheet: Record<string, unknown>;
    runtimeCollections?: DerivedRuntimeCollectionsView;
    config: AdvancementDerivedActorStateConfig;
    lookup: Dnd5eSrdLookup;
  }): CompiledCharacterDerivedState {
    const canonical = getPointer(input.moduleSheet, input.config.canonicalAdvancementPath);
    const advancementState = advancementStateSchema.parse(canonical);
    const providerAdvancementView: ProviderAdvancementView = {
      tracks: advancementState.tracks.map((track) => ({
        ...track,
        trackRef: input.lookup.resolveTrackRef(track)
      }))
    };
    const totalLevel = sumTrackRanks(advancementState.tracks);
    const proficiencyBonus = input.lookup.resolveNumericScale({
      scaleId: 'proficiency_bonus',
      rank: totalLevel
    });
    const className = classNameFromSheet(input.moduleSheet);
    const speciesId = speciesIdFromSheet(input.moduleSheet);
    const abilities = abilitiesFromSheet(input.moduleSheet);
    const constitutionModifier = abilityModifier(abilities.constitution);
    const classFeatureResources = featureResources({
      className,
      level: totalLevel
    });
    const casterValues = spellcasting({
      className,
      moduleSheet: input.moduleSheet,
      proficiencyBonus
    });
    const grantedAccess = dedupeRefs([
      ...input.lookup.resolveGrantedAccess({
        advancementState,
        providerAdvancementView,
        moduleSheet: input.moduleSheet
      }),
      ...originGrantedAccess(input.moduleSheet)
    ]);

    return {
      advancementState,
      providerAdvancementView,
      document: {
        providerId: 'dnd5e_srd_v1',
        providerVersion: '1',
        sourceSheetVersion: input.sheetVersion,
        compiledAt: '1970-01-01T00:00:00.000Z',
        outputs: [
          { kind: 'numeric_value', id: 'proficiency_bonus', value: proficiencyBonus },
          { kind: 'resource_ceiling', id: 'hit_dice', value: totalLevel },
          ...grantedAccess.map((ref) => ({
            kind: 'access_ref' as const,
            id: 'granted_feature',
            ref
          }))
        ]
      },
      derivedCacheView: {
        progression: {
          totalLevel,
          proficiencyBonus
        },
        defense: {
          hitPointsMax: hitPointsMax({
            className,
            level: totalLevel,
            constitutionModifier,
            speciesId
          }),
          armorClass: armorClass({
            moduleSheet: input.moduleSheet,
            runtimeCollections: input.runtimeCollections
          })
        },
        resources: {
          hitDiceMax: totalLevel,
          ...classFeatureResources,
          spellSlots: spellSlots({
            className,
            level: totalLevel
          })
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
            hitBonus: weaponHitBonus({
              moduleSheet: input.moduleSheet,
              runtimeCollections: input.runtimeCollections,
              proficiencyBonus
            })
          }
        },
        spellcasting: {
          spellAttackModifier: casterValues.spellAttackModifier,
          spellSaveDc: casterValues.spellSaveDc,
          preparedSpells: preparedSpellIds({
            moduleSheet: input.moduleSheet,
            runtimeCollections: input.runtimeCollections
          })
        },
        access: {
          grantedFeatures: grantedAccess.map((ref) => ({
            kind: ref.kind,
            id: ref.id
          }))
        }
      }
    };
  }
};
