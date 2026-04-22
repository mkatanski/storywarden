import { describe, expect, it } from 'vitest';
import { dnd5eSrdV1Provider } from '../../src/advancement-derived-state/providers/dnd5e-srd-v1.js';

describe('dnd5eSrdV1Provider', () => {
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
        canonicalAdvancementPath: '/mechanics/advancement',
        lookupRoles: {
          classTrackSource: 'required',
          breakpointResolution: 'required',
          progressionScaling: 'required',
          grantedFeatureResolution: 'required'
        },
        compatibility: {
          derivedCacheLayout: 'dnd5e_srd_v1'
        }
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
});
