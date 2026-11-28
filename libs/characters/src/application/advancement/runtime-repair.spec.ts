import { describe, expect, it, vi } from 'vitest';
import { rebuildCharacterDerivedStateIfStale } from './runtime-repair';
import { charactersCampaign } from '../../testing/characters-contexts';
import { StaticCharacterRulesLookups } from '../../testing/characters-systems';

const dnd5eBasic = { systemModuleId: 'dnd5e-basic', systemModuleVersion: '1.0.0' };

describe('rebuildCharacterDerivedStateIfStale', () => {
  it('rebuilds stale provider projections, replaces compatibility cache, and preserves summary fields', () => {
    const characterRepo = {
      upsert: vi.fn()
    };
    const lookup = {
      resolveTrackRef: vi.fn(() => ({ kind: 'class', id: 'fighter' })),
      resolveNumericScale: vi.fn(() => 2),
      resolveGrantedAccess: vi.fn(() => [])
    };
    const campaign = charactersCampaign('cmp_1', { system: dnd5eBasic });
    const service = {
      isEnabled: vi.fn().mockReturnValue(true),
      needsRebuild: vi.fn().mockReturnValue(true),
      compile: vi.fn().mockReturnValue({
        advancementState: { tracks: [] },
        providerAdvancementView: { tracks: [] },
        document: {
          providerId: 'dnd5e_srd_v1',
          providerVersion: '1',
          sourceSheetVersion: 2,
          compiledAt: '2026-04-20T12:10:00.000Z',
          outputs: [{ kind: 'numeric_value', id: 'proficiency_bonus', value: 2 }]
        },
        derivedCacheView: {
          progression: {
            proficiencyBonus: 2
          }
        }
      }),
      upsert: vi.fn()
    };

    const character = {
      id: 'pc_1',
      campaignId: 'cmp_1',
      systemModuleId: 'dnd5e-basic',
      systemModuleVersion: '1.0.0',
      kind: 'player',
      sheetVersion: 2,
      moduleSheet: {
        identity: { name: 'Nim', archetype: 'Scout' },
        narrative: { origin: 'Road warden camp' },
        mechanics: {
          advancement: {
            tracks: []
          }
        }
      },
      derivedCache: {
        staleFlag: true
      }
    };

    const result = rebuildCharacterDerivedStateIfStale({
      campaign,
      character,
      advancementDerivedStateService: service,
      rulesLookups: new StaticCharacterRulesLookups({ advancementDerivedStateLookup: lookup }),
      characterRepo,
      mappings: {
        displayName: '/identity/name',
        summary: ['/identity/archetype', '/narrative/origin']
      }
    });

    expect(result.rebuilt).toBe(true);
    expect(result.character.derivedCache).toEqual({
      progression: {
        proficiencyBonus: 2
      },
      displayName: 'Nim',
      summary: ['Scout', 'Road warden camp']
    });
    expect(characterRepo.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'pc_1',
        derivedCache: {
          progression: {
            proficiencyBonus: 2
          },
          displayName: 'Nim',
          summary: ['Scout', 'Road warden camp']
        }
      })
    );
    expect(service.compile).toHaveBeenCalledTimes(1);
    expect(service.compile).toHaveBeenCalledWith(
      campaign,
      expect.objectContaining({
        lookup
      })
    );
    expect(service.upsert).toHaveBeenCalledTimes(1);
  });

  it('passes canonical runtime collection snapshots into stale provider rebuilds', () => {
    const runtimeCollections = {
      ownedItems: [
        {
          itemRef: { kind: 'item' as const, id: 'chain_mail' },
          location: 'equipped',
          assignmentKey: 'armor'
        }
      ],
      preparedPowerRefs: [{ kind: 'spell' as const, id: 'bless' }]
    };
    const campaign = charactersCampaign('cmp_1', { system: dnd5eBasic });
    const service = {
      isEnabled: vi.fn().mockReturnValue(true),
      needsRebuild: vi.fn().mockReturnValue(true),
      compile: vi.fn().mockReturnValue({
        advancementState: { tracks: [] },
        providerAdvancementView: { tracks: [] },
        document: {
          providerId: 'dnd5e_srd_v1',
          providerVersion: '1',
          sourceSheetVersion: 1,
          compiledAt: '2026-04-24T12:10:00.000Z',
          outputs: []
        },
        derivedCacheView: {
          defense: {
            armorClass: 16
          }
        }
      }),
      upsert: vi.fn()
    };

    rebuildCharacterDerivedStateIfStale({
      campaign,
      character: {
        id: 'pc_1',
        campaignId: 'cmp_1',
        systemModuleId: 'dnd5e-basic',
        systemModuleVersion: '1.0.0',
        kind: 'player',
        sheetVersion: 1,
        moduleSheet: {
          identity: { name: 'Nim' },
          mechanics: {
            advancement: {
              tracks: []
            }
          }
        },
        derivedCache: {}
      },
      advancementDerivedStateService: service,
      rulesLookups: new StaticCharacterRulesLookups({ advancementDerivedStateLookup: {} }),
      characterRepo: {
        upsert: vi.fn()
      },
      runtimeCollections,
      mappings: {
        displayName: '/identity/name',
        summary: []
      }
    });

    expect(service.compile).toHaveBeenCalledWith(
      campaign,
      expect.objectContaining({
        runtimeCollections
      })
    );
  });
});
