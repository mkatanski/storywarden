import { getPointer } from '@storywarden/shared/util';
import {
  advancementStateSchema,
  type AdvancementDerivedStateProvider,
  type ProviderAdvancementView
} from '@storywarden/characters';
import {
  abilityModifier,
  armorClass,
  featureResources,
  hitPointsMax,
  spellSlots,
  spellcasting,
  sumTrackRanks,
  weaponHitBonus
} from './derived-values';
import { dedupeRefs, originGrantedAccess } from './granted-access';
import { createSrd5eV1DefaultLookup, srd5eLookupSchema, type Srd5eLookup } from './lookup';
import { proficiencyTotals } from './proficiency-totals';
import {
  abilitiesFromSheet,
  classNameFromSheet,
  preparedSpellIds,
  speciesIdFromSheet
} from './sheet-readers';

/**
 * The version of what the provider compiles. Session startup compiles a character's derived state
 * again when the stored one names another version, so a change to the derived cache's shape bumps
 * it: version 2 replaced the `checks.default` and `saves.default` zeroes with totals per ability
 * and skill.
 */
const PROVIDER_VERSION = '2';

export const srd5eV1Provider: AdvancementDerivedStateProvider<Srd5eLookup> = {
  id: 'srd5e_v1',
  version: PROVIDER_VERSION,
  lookupSchema: srd5eLookupSchema,
  createDefaultLookup: createSrd5eV1DefaultLookup,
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
        providerId: 'srd5e_v1',
        providerVersion: PROVIDER_VERSION,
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
        ...proficiencyTotals({ moduleSheet: input.moduleSheet, proficiencyBonus }),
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
