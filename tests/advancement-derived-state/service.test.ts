import { describe, expect, it, vi } from 'vitest';
import { createAdvancementDerivedStateService } from '../../src/advancement-derived-state/service.js';
import { defined } from '../support/defined.js';

describe('createAdvancementDerivedStateService', () => {
  it('marks missing or mismatched persisted projections as stale and upserts compiled documents', () => {
    const repo = {
      get: vi.fn().mockReturnValue({
        characterId: 'pc_1',
        advancementState: { tracks: [] },
        document: {
          providerId: 'dnd5e_srd_v1',
          providerVersion: '0',
          sourceSheetVersion: 1,
          compiledAt: '2026-04-20T11:00:00.000Z',
          outputs: []
        }
      }),
      upsert: vi.fn()
    };

    const fakeProvider = {
      id: 'dnd5e_srd_v1',
      version: '1',
      compile: vi.fn().mockReturnValue({
        advancementState: { tracks: [] },
        providerAdvancementView: { tracks: [] },
        document: {
          providerId: 'dnd5e_srd_v1',
          providerVersion: '1',
          sourceSheetVersion: 2,
          compiledAt: '2026-04-20T12:00:00.000Z',
          outputs: [{ kind: 'numeric_value', id: 'proficiency_bonus', value: 2 }]
        },
        derivedCacheView: {
          progression: {
            proficiencyBonus: 2
          }
        }
      })
    };

    const service = createAdvancementDerivedStateService({
      system: {
        advancementDerivedActorState: {
          provider: 'dnd5e_srd_v1',
          configPath: '/tmp/advancement-derived-state.yaml',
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
          }
        }
      },
      repo,
      providers: {
        dnd5e_srd_v1: fakeProvider
      },
      now: () => '2026-04-20T12:00:00.000Z'
    });

    const character = {
      id: 'pc_1',
      campaignId: 'cmp_1',
      systemModuleId: 'dnd5e-basic',
      systemModuleVersion: '1.0.0',
      kind: 'player',
      sheetVersion: 2,
      moduleSheet: {
        mechanics: {
          advancement: {
            tracks: []
          }
        }
      },
      derivedCache: {}
    };

    expect(service.needsRebuild({ character })).toBe(true);

    const compiled = service.compile({
      characterId: character.id,
      sheetVersion: character.sheetVersion,
      moduleSheet: character.moduleSheet,
      lookup: {
        resolveTrackRef: () => ({ kind: 'class', id: 'fighter' }),
        resolveNumericScale: () => 2,
        resolveGrantedAccess: () => []
      }
    });

    service.upsert({
      characterId: character.id,
      compiled: defined(compiled, 'compiled projection')
    });

    expect(fakeProvider.compile).toHaveBeenCalledTimes(1);
    expect(repo.upsert).toHaveBeenCalledWith({
      characterId: 'pc_1',
      advancementState: { tracks: [] },
      document: {
        providerId: 'dnd5e_srd_v1',
        providerVersion: '1',
        sourceSheetVersion: 2,
        compiledAt: '2026-04-20T12:00:00.000Z',
        outputs: [{ kind: 'numeric_value', id: 'proficiency_bonus', value: 2 }]
      }
    });
  });
});
