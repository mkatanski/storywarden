import { getPointer } from '@storywarden/shared/util';
import {
  advancementStateSchema,
  type AdvancementDerivedStateProvider,
  type ProviderAdvancementView
} from '@storywarden/characters';
import { srd5eCreatureDerivedCache } from './creature-derived-cache';
import {
  abilityModifier,
  armorClass,
  classLevelOf,
  featureUses,
  hitPointBonusPerLevel,
  hitPointsMax,
  spellSlots,
  spellcasting,
  sumTrackRanks,
  weaponAttacks
} from './derived-values';
import { dedupeRefs, originGrantedAccess } from './granted-access';
import { createSrd5eV1Lookup, srd5eLookupSchema, type Srd5eLookup } from './lookup';
import { srd5eOwnedCollectionRules } from './owned-collection-rules';
import { proficiencyTotals } from './proficiency-totals';
import {
  abilitiesFromSheet,
  classNameFromSheet,
  equippedState,
  speciesFromSheet
} from './sheet-readers';
import { preparedSpellsOf } from './spell-preparation';

/**
 * The version of what the provider compiles. Session startup compiles a character's derived state
 * again when the stored one names another version, so a change to the derived cache's shape or
 * numbers bumps it: version 2 replaced the `checks.default` and `saves.default` zeroes with totals
 * per ability and skill, and version 3 replaced `attacks.default` with an attack bonus per equipped
 * weapon and the fixed feature resource keys with the class table's `featureUses`, and reads every
 * number from the module's compendium. Version 4 reads the equipped items and prepared spells from
 * the character's owned collection alone, where version 3 read the sheet's when nothing was
 * equipped or prepared. Version 5 adds to the prepared spells the ones the character's class and
 * subclass features always have prepared at its level, which version 4 left out when the
 * collection did not prepare them.
 */
const PROVIDER_VERSION = '5';

export const srd5eV1Provider: AdvancementDerivedStateProvider<Srd5eLookup> = {
  id: 'srd5e_v1',
  version: PROVIDER_VERSION,
  lookupSchema: srd5eLookupSchema,
  createLookup: createSrd5eV1Lookup,
  ownedCollectionRules: srd5eOwnedCollectionRules,
  encounterEntityDerivedCache: srd5eCreatureDerivedCache,
  compile(input) {
    const { lookup, moduleSheet } = input;
    const canonical = getPointer(moduleSheet, input.config.canonicalAdvancementPath);
    const advancementState = advancementStateSchema.parse(canonical);
    const providerAdvancementView: ProviderAdvancementView = {
      tracks: advancementState.tracks.map((track) => ({
        ...track,
        trackRef: lookup.resolveTrackRef(track)
      }))
    };
    const totalLevel = sumTrackRanks(advancementState.tracks);
    const className = classNameFromSheet(moduleSheet);
    const characterClass = className ? lookup.characterClass(className) : undefined;
    const classLevel = characterClass ? classLevelOf(characterClass, totalLevel) : undefined;
    const proficiencyBonus = classLevel?.proficiencyBonus ?? 0;
    const speciesName = speciesFromSheet(moduleSheet);
    const species = speciesName ? lookup.species(speciesName) : undefined;
    const abilities = abilitiesFromSheet(moduleSheet);
    const equipped = equippedState({ moduleSheet, runtimeCollections: input.runtimeCollections });
    const grantedAccess = dedupeRefs([
      ...lookup.resolveGrantedAccess({ advancementState, providerAdvancementView, moduleSheet }),
      ...originGrantedAccess({ lookup, species, moduleSheet })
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
        progression: { totalLevel, proficiencyBonus },
        defense: {
          hitPointsMax: hitPointsMax({
            characterClass,
            level: totalLevel,
            constitutionModifier: abilityModifier(abilities.constitution),
            bonusPerLevel: hitPointBonusPerLevel(lookup, species)
          }),
          armorClass: armorClass({
            lookup,
            armorId: equipped.armorId,
            shieldId: equipped.shieldId,
            dexterityModifier: abilityModifier(abilities.dexterity),
            characterClass
          })
        },
        resources: {
          hitDiceMax: totalLevel,
          featureUses: featureUses(classLevel),
          spellSlots: spellSlots(classLevel)
        },
        ...proficiencyTotals({
          moduleSheet,
          skills: lookup.skills(),
          characterClass,
          proficiencyBonus
        }),
        attacks: weaponAttacks({
          lookup,
          weaponIds: equipped.weaponIds,
          abilities,
          characterClass,
          proficiencyBonus
        }),
        spellcasting: {
          ...spellcasting({ characterClass, abilities, proficiencyBonus }),
          preparedSpells: preparedSpellsOf(input)
        },
        access: {
          grantedFeatures: grantedAccess.map((ref) => ({ kind: ref.kind, id: ref.id }))
        }
      }
    };
  }
};
