import { describe, expect, it } from 'vitest';
import { SqliteCampaignRepository } from '#domains/campaign/campaign-repository.js';
import { SqliteCharacterRepository } from '#domains/actors/characters/character-repository.js';
import { SqliteCharacterDerivedStateRepository } from '#domains/actors/advancement/character-derived-state-repository.js';
import { createDatabase, runMigrations } from '#infra/db/database.js';

function seedRuntimeCharacter() {
  const db = createDatabase(':memory:');
  runMigrations(db);

  const campaigns = new SqliteCampaignRepository(db);
  const characters = new SqliteCharacterRepository(db);
  const campaignId = campaigns.create({
    name: 'Ashfall',
    playMode: 'solo',
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0'
  });

  characters.upsert({
    id: 'pc_1',
    campaignId,
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    kind: 'player',
    sheetVersion: 1,
    moduleSheet: {
      mechanics: {
        advancement: {
          tracks: []
        }
      }
    },
    derivedCache: {}
  });

  return {
    db,
    derivedState: new SqliteCharacterDerivedStateRepository(db)
  };
}

describe('character derived state repository', () => {
  it('stores one projection document per runtime character and cascades on delete', () => {
    const { db, derivedState } = seedRuntimeCharacter();

    derivedState.upsert({
      characterId: 'pc_1',
      advancementState: {
        tracks: [
          {
            trackId: 'class_progression',
            rank: 1,
            selections: [{ kind: 'class', id: 'fighter' }],
            breakpointIds: []
          }
        ]
      },
      document: {
        providerId: 'dnd5e_srd_v1',
        providerVersion: '1',
        sourceSheetVersion: 1,
        compiledAt: '2026-04-20T12:00:00.000Z',
        outputs: [{ kind: 'resource_ceiling', id: 'hit_dice', value: 1 }]
      }
    });

    derivedState.upsert({
      characterId: 'pc_1',
      advancementState: {
        tracks: [
          {
            trackId: 'class_progression',
            rank: 2,
            selections: [{ kind: 'class', id: 'fighter' }],
            breakpointIds: ['level_2']
          }
        ]
      },
      document: {
        providerId: 'dnd5e_srd_v1',
        providerVersion: '1',
        sourceSheetVersion: 2,
        compiledAt: '2026-04-20T13:00:00.000Z',
        outputs: [{ kind: 'resource_ceiling', id: 'hit_dice', value: 2 }]
      }
    });

    expect(derivedState.get('pc_1')).toEqual({
      characterId: 'pc_1',
      advancementState: {
        tracks: [
          {
            trackId: 'class_progression',
            rank: 2,
            selections: [{ kind: 'class', id: 'fighter' }],
            breakpointIds: ['level_2']
          }
        ]
      },
      document: {
        providerId: 'dnd5e_srd_v1',
        providerVersion: '1',
        sourceSheetVersion: 2,
        compiledAt: '2026-04-20T13:00:00.000Z',
        outputs: [{ kind: 'resource_ceiling', id: 'hit_dice', value: 2 }]
      }
    });

    db.prepare('DELETE FROM runtime_characters WHERE id = ?').run('pc_1');

    expect(derivedState.get('pc_1')).toBeNull();
  });
});
