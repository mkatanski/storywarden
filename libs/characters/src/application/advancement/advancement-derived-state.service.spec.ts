import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdvancementDerivedStateService } from './advancement-derived-state.service';
import { defined } from '@storywarden/shared/testing';
import { CharacterDerivedStateRepository } from '../ports/character-derived-state.repository';
import type { CharacterDerivedStateRecord } from '../../domain/advancement.types';
import {
  charactersSystem,
  StaticAdvancementProviders,
  StaticCharactersSystemSource
} from '../../testing/characters-systems';
import { charactersCampaign } from '../../testing/characters-contexts';

/** A derived-state store that holds one stored record and keeps what is upserted. */
class OneRecordRepository extends CharacterDerivedStateRepository {
  constructor(private readonly stored: CharacterDerivedStateRecord) {
    super();
  }

  override upsert(): void {
    // The spec reads the upserts from a spy on this method.
  }

  override get(characterId: string): CharacterDerivedStateRecord | null {
    return characterId === this.stored.characterId ? this.stored : null;
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-04-20T12:00:00.000Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('AdvancementDerivedStateService', () => {
  it('marks missing or mismatched persisted projections as stale and upserts compiled documents', () => {
    const repo = new OneRecordRepository({
      characterId: 'pc_1',
      advancementState: { tracks: [] },
      document: {
        providerId: 'dnd5e_srd_v1',
        providerVersion: '0',
        sourceSheetVersion: 1,
        compiledAt: '2026-04-20T11:00:00.000Z',
        outputs: []
      }
    });
    const upsert = vi.spyOn(repo, 'upsert');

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

    const service = new AdvancementDerivedStateService(
      repo,
      new StaticAdvancementProviders({
        dnd5e_srd_v1: fakeProvider
      }),
      new StaticCharactersSystemSource(
        charactersSystem({
          id: 'dnd5e-basic',
          version: '1.0.0',
          advancementDerivedActorState: {
            provider: 'dnd5e_srd_v1',
            configPath: '/tmp/advancement-derived-state.yaml',
            config: {
              canonicalAdvancementPath: '/mechanics/advancement'
            }
          }
        })
      )
    );
    const campaign = charactersCampaign('cmp_1', {
      system: { systemModuleId: 'dnd5e-basic', systemModuleVersion: '1.0.0' }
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

    expect(service.needsRebuild(campaign, { character })).toBe(true);

    const compiled = service.compile(campaign, {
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
    expect(upsert).toHaveBeenCalledWith({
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
