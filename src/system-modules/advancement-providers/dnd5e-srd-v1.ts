import { getPointer } from '#shared/json-pointer.js';
import { advancementStateSchema } from '#domains/actors/advancement/types.js';
import type {
  AdvancementDerivedStateProvider,
  ProviderAdvancementView
} from '#domains/actors/advancement/types.js';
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
  createDnd5eSrdV1DefaultLookup,
  dnd5eSrdLookupSchema,
  type Dnd5eSrdLookup
} from './dnd5e-srd-v1/lookup.js';
import {
  abilitiesFromSheet,
  classNameFromSheet,
  preparedSpellIds,
  speciesIdFromSheet
} from './dnd5e-srd-v1/sheet-readers.js';

export { createDnd5eSrdV1DefaultLookup, type Dnd5eSrdLookup };

export const dnd5eSrdV1Provider: AdvancementDerivedStateProvider<Dnd5eSrdLookup> = {
  id: 'dnd5e_srd_v1',
  version: '1',
  lookupSchema: dnd5eSrdLookupSchema,
  createDefaultLookup: createDnd5eSrdV1DefaultLookup,
  compile(input) {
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
