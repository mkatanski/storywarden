import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { drizzleDatabaseOn, seedCampaign, sqliteError } from '@storywarden/core/testing';
import { DrizzleCharacterRepository } from './drizzle-character.repository';
import { DrizzleCharacterDerivedStateRepository } from './drizzle-character-derived-state.repository';
import { createDatabase, runMigrations } from '@storywarden/core/database';

function seedRuntimeCharacter() {
  const db = createDatabase(':memory:');
  runMigrations(db);

  const drizzle = drizzleDatabaseOn(db);
  const characters = new DrizzleCharacterRepository(drizzle);
  const campaignId = seedCampaign(db, {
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
    derivedState: new DrizzleCharacterDerivedStateRepository(drizzle)
  };
}

const LONG_AGO = '2000-01-01 00:00:00';

function derivedStateOf(characterId: string, rank: number) {
  return {
    characterId,
    advancementState: {
      tracks: [{ trackId: 'class_progression', rank, selections: [], breakpointIds: [] }]
    },
    document: {
      providerId: 'dnd5e_srd_v1',
      providerVersion: '1',
      sourceSheetVersion: rank,
      compiledAt: '2026-04-20T12:00:00.000Z',
      outputs: []
    }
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
  it('replaces the document of an existing character, keeps its creation time and refreshes its update time', () => {
    const { db, derivedState } = seedRuntimeCharacter();
    derivedState.upsert(derivedStateOf('pc_1', 1));
    db.prepare('UPDATE character_derived_state_documents SET created_at = ?, updated_at = ?').run(
      LONG_AGO,
      LONG_AGO
    );

    derivedState.upsert(derivedStateOf('pc_1', 2));

    expect(derivedState.get('pc_1')).toEqual(derivedStateOf('pc_1', 2));
    const stored = db
      .prepare(
        'SELECT created_at AS createdAt, updated_at AS updatedAt FROM character_derived_state_documents'
      )
      .get() as { createdAt: string; updatedAt: string } | undefined;

    expect(stored?.createdAt).toBe(LONG_AGO);
    expect(stored?.updatedAt).not.toBe(LONG_AGO);
  });

  it('keeps the driver error of a document for an unknown character', () => {
    const { derivedState } = seedRuntimeCharacter();

    expect(() => {
      derivedState.upsert(derivedStateOf('missing', 1));
    }).toThrow(
      expect.objectContaining({
        message: 'FOREIGN KEY constraint failed',
        ...sqliteError('SQLITE_CONSTRAINT_FOREIGNKEY')
      })
    );
  });

  it('names the column and the character when a stored document does not match its schema', () => {
    const { db, derivedState } = seedRuntimeCharacter();
    derivedState.upsert(derivedStateOf('pc_1', 1));
    db.prepare(
      `UPDATE character_derived_state_documents SET advancement_state_json = '{"tracks": 1}'`
    ).run();

    expect(() => derivedState.get('pc_1')).toThrow(
      'Invalid advancement_state_json stored for character pc_1: ✖ Invalid input: expected array, received number\n  → at tracks'
    );
  });
});
