import { getPointer } from '../../characters/json-pointer.js';
import { advancementStateSchema, type PackScopedRef } from '../../capabilities/types.js';
import type {
  AdvancementDerivedActorStateConfig,
  CompiledCharacterDerivedState,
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
  }): PackScopedRef[];
};

function sumTrackRanks(tracks: Array<{ rank?: number }>) {
  return tracks.reduce((sum, track) => sum + (track.rank ?? 0), 0);
}

export const dnd5eSrdV1Provider = {
  id: 'dnd5e_srd_v1',
  version: '1',
  compile(input: {
    characterId: string;
    sheetVersion: number;
    moduleSheet: Record<string, unknown>;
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
    const grantedAccess = input.lookup.resolveGrantedAccess({
      advancementState,
      providerAdvancementView
    });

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
        resources: {
          hitDiceMax: totalLevel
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
