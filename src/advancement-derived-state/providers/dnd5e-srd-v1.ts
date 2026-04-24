import { getPointer } from '../../characters/json-pointer.js';
import { advancementStateSchema, type PackScopedRef } from '../../capabilities/types.js';
import type {
  AdvancementDerivedActorStateConfig,
  CompiledCharacterDerivedState,
  DerivedRuntimeCollectionsView,
  ProviderAdvancementView
} from '../types.js';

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

function sumTrackRanks(tracks: Array<{ rank?: number }>) {
  return tracks.reduce((sum, track) => sum + (track.rank ?? 0), 0);
}

function readRecord(input: unknown): Record<string, unknown> {
  return input && typeof input === 'object' && !Array.isArray(input)
    ? input as Record<string, unknown>
    : {};
}

function readString(input: unknown) {
  return typeof input === 'string' ? input : '';
}

function abilityModifier(score: unknown) {
  if (typeof score !== 'number' || !Number.isFinite(score)) {
    return 0;
  }

  return Math.floor((score - 10) / 2);
}

function classNameFromSheet(moduleSheet: Record<string, unknown>) {
  return readString(readRecord(moduleSheet.identity).className);
}

function speciesIdFromSheet(moduleSheet: Record<string, unknown>) {
  return readString(readRecord(moduleSheet.identity).species)
    .toLowerCase()
    .replaceAll(' ', '_');
}

function backgroundIdFromSheet(moduleSheet: Record<string, unknown>) {
  return readString(readRecord(moduleSheet.identity).background)
    .toLowerCase()
    .replaceAll(' ', '_');
}

function mechanicsFromSheet(moduleSheet: Record<string, unknown>) {
  return readRecord(moduleSheet.mechanics);
}

function abilitiesFromSheet(moduleSheet: Record<string, unknown>) {
  return readRecord(mechanicsFromSheet(moduleSheet).abilities);
}

function equippedFromSheet(moduleSheet: Record<string, unknown>) {
  return readRecord(mechanicsFromSheet(moduleSheet).equipped);
}

function equippedFromRuntimeCollections(runtimeCollections?: DerivedRuntimeCollectionsView) {
  const equippedItems =
    runtimeCollections?.ownedItems.filter((item) => item.location === 'equipped') ?? [];

  if (equippedItems.length === 0) {
    return null;
  }

  const armor = equippedItems.find((item) => item.assignmentKey === 'armor')?.itemRef.id;
  const shield = equippedItems.find((item) => item.assignmentKey === 'shield')?.itemRef.id;
  const weapons = equippedItems
    .filter((item) => item.assignmentKey === 'weapon')
    .map((item) => item.itemRef.id);

  return {
    armor: armor ?? '',
    shield: shield ?? '',
    weapons
  };
}

function equippedState(input: {
  moduleSheet: Record<string, unknown>;
  runtimeCollections?: DerivedRuntimeCollectionsView;
}) {
  return (
    equippedFromRuntimeCollections(input.runtimeCollections) ??
    equippedFromSheet(input.moduleSheet)
  );
}

function preparedSpellIds(input: {
  moduleSheet: Record<string, unknown>;
  runtimeCollections?: DerivedRuntimeCollectionsView;
}) {
  const preparedFromRuntime =
    input.runtimeCollections?.preparedPowerRefs
      .filter((ref) => ref.kind === 'spell')
      .map((ref) => ref.id) ?? [];

  if (preparedFromRuntime.length > 0) {
    return preparedFromRuntime;
  }

  const preparedFromSheet = mechanicsFromSheet(input.moduleSheet).preparedSpells;

  return Array.isArray(preparedFromSheet)
    ? preparedFromSheet.filter((entry): entry is string => typeof entry === 'string')
    : [];
}

function hitPointsMax(input: {
  className: string;
  level: number;
  constitutionModifier: number;
  speciesId: string;
}) {
  const level = Math.max(0, Math.min(3, input.level));

  if (level === 0) {
    return 0;
  }

  if (input.className === 'Fighter') {
    return (
      10 +
      input.constitutionModifier +
      (level - 1) * (6 + input.constitutionModifier) +
      (input.speciesId === 'dwarf' ? level : 0)
    );
  }

  if (input.className === 'Cleric') {
    return (
      8 +
      input.constitutionModifier +
      (level - 1) * (5 + input.constitutionModifier) +
      (input.speciesId === 'dwarf' ? level : 0)
    );
  }

  return 0;
}

function armorClass(input: {
  moduleSheet: Record<string, unknown>;
  runtimeCollections?: DerivedRuntimeCollectionsView;
}) {
  const abilities = abilitiesFromSheet(input.moduleSheet);
  const equipped = equippedState(input);
  const armorId = readString(equipped.armor);
  const shieldBonus = readString(equipped.shield) === 'shield' ? 2 : 0;
  const dexterityModifier = abilityModifier(abilities.dexterity);

  if (armorId === 'chain_mail') {
    return 16 + shieldBonus;
  }

  if (armorId === 'chain_shirt') {
    return 13 + Math.min(2, dexterityModifier) + shieldBonus;
  }

  return 10 + dexterityModifier + shieldBonus;
}

function firstWeaponId(input: {
  moduleSheet: Record<string, unknown>;
  runtimeCollections?: DerivedRuntimeCollectionsView;
}) {
  const weapons = equippedState(input).weapons;

  if (Array.isArray(weapons) && typeof weapons[0] === 'string') {
    return weapons[0];
  }

  return '';
}

function weaponHitBonus(input: {
  moduleSheet: Record<string, unknown>;
  runtimeCollections?: DerivedRuntimeCollectionsView;
  proficiencyBonus: number;
}) {
  const abilities = abilitiesFromSheet(input.moduleSheet);
  const weaponId = firstWeaponId(input);

  if (weaponId === 'greatsword' || weaponId === 'mace') {
    return abilityModifier(abilities.strength) + input.proficiencyBonus;
  }

  return 0;
}

function spellcasting(input: {
  className: string;
  moduleSheet: Record<string, unknown>;
  proficiencyBonus: number;
}) {
  if (input.className !== 'Cleric') {
    return {
      spellAttackModifier: 0,
      spellSaveDc: 0
    };
  }

  const wisdomModifier = abilityModifier(abilitiesFromSheet(input.moduleSheet).wisdom);

  return {
    spellAttackModifier: wisdomModifier + input.proficiencyBonus,
    spellSaveDc: 8 + wisdomModifier + input.proficiencyBonus
  };
}

function featureResources(input: { className: string; level: number }) {
  return {
    secondWindMax: input.className === 'Fighter' && input.level >= 1 && input.level <= 3 ? 2 : 0,
    actionSurgeMax: input.className === 'Fighter' && input.level >= 2 && input.level <= 3 ? 1 : 0,
    channelDivinityMax: input.className === 'Cleric' && input.level >= 2 && input.level <= 3 ? 2 : 0
  };
}

function spellSlots(input: { className: string; level: number }) {
  if (input.className !== 'Cleric') {
    return {
      1: 0,
      2: 0
    };
  }

  if (input.level === 1) {
    return {
      1: 2,
      2: 0
    };
  }

  if (input.level === 2) {
    return {
      1: 3,
      2: 0
    };
  }

  if (input.level === 3) {
    return {
      1: 4,
      2: 2
    };
  }

  return {
    1: 0,
    2: 0
  };
}

function originGrantedAccess(moduleSheet: Record<string, unknown>): PackScopedRef[] {
  const speciesFeatureIds: Record<string, string[]> = {
    human: ['human_resourceful', 'human_skillful', 'human_versatile_skilled'],
    dwarf: ['dwarven_resilience', 'dwarven_toughness', 'stonecunning'],
    halfling: ['halfling_brave', 'halfling_luck', 'halfling_nimbleness', 'naturally_stealthy'],
    orc: ['orc_adrenaline_rush', 'orc_darkvision', 'orc_relentless_endurance']
  };
  const backgroundFeatIds: Record<string, string> = {
    acolyte: 'magic_initiate_cleric',
    criminal: 'alert',
    sage: 'magic_initiate_wizard',
    soldier: 'savage_attacker'
  };
  const speciesId = speciesIdFromSheet(moduleSheet);
  const backgroundId = backgroundIdFromSheet(moduleSheet);
  const speciesRefs =
    speciesFeatureIds[speciesId]?.map((id) => ({ kind: 'feature' as const, id })) ?? [];
  const backgroundFeatId = backgroundFeatIds[backgroundId];

  return [
    ...speciesRefs,
    ...(backgroundFeatId ? [{ kind: 'feat' as const, id: backgroundFeatId }] : [])
  ];
}

function dedupeRefs(refs: PackScopedRef[]) {
  const seen = new Set<string>();

  return refs.filter((ref) => {
    const key = `${ref.kind}:${ref.id}`;

    if (seen.has(key)) {
      return false;
    }

    seen.add(key);
    return true;
  });
}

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
    const canonical = getPointer(
      input.moduleSheet,
      input.config.canonicalAdvancementPath
    );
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
