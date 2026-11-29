import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { createDatabase, runMigrations, type GameDb } from '@storywarden/core/database';
import {
  drizzleDatabaseOn,
  seedCampaign,
  sqliteError,
  transactionRunnerOn
} from '@storywarden/core/testing';
import type { UpsertRuntimeCharacterInput } from '../../application/ports/character.repository';
import { DrizzleCharacterRepository } from './drizzle-character.repository';

const LONG_AGO = '2000-01-01 00:00:00';

function seedRepository() {
  const db = createDatabase(':memory:');
  runMigrations(db);
  seedCampaign(db, { id: 'camp_a' });
  seedCampaign(db, { id: 'camp_b' });

  return { db, characters: new DrizzleCharacterRepository(drizzleDatabaseOn(db)) };
}

function character(
  id: string,
  overrides: Partial<UpsertRuntimeCharacterInput> = {}
): UpsertRuntimeCharacterInput {
  return {
    id,
    campaignId: 'camp_a',
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    kind: 'player',
    sheetVersion: 1,
    moduleSheet: { identity: { name: id } },
    ...overrides
  };
}

function timestampsOf(db: GameDb, id: string) {
  return db
    .prepare(
      'SELECT created_at AS createdAt, updated_at AS updatedAt FROM runtime_characters WHERE id = ?'
    )
    .get(id) as { createdAt: string; updatedAt: string } | undefined;
}

describe('DrizzleCharacterRepository', () => {
  it('stores a new character with an empty derived cache and no source library', () => {
    const { characters } = seedRepository();

    characters.upsert(character('pc_1'));

    expect(characters.get('pc_1')).toEqual({
      id: 'pc_1',
      campaignId: 'camp_a',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0',
      kind: 'player',
      sheetVersion: 1,
      sourceLibraryId: undefined,
      moduleSheetJson: '{"identity":{"name":"pc_1"}}',
      derivedCacheJson: '{}',
      moduleSheet: { identity: { name: 'pc_1' } },
      derivedCache: {}
    });
    expect(characters.get('missing')).toBeNull();
  });

  it('replaces every column of an existing character, keeps its creation time and refreshes its update time', () => {
    const { db, characters } = seedRepository();
    characters.upsert(character('pc_1'));
    db.prepare('UPDATE runtime_characters SET created_at = ?, updated_at = ?').run(
      LONG_AGO,
      LONG_AGO
    );

    characters.upsert(
      character('pc_1', {
        campaignId: 'camp_b',
        systemModuleId: 'other-system',
        systemModuleVersion: '9.9.9',
        kind: 'companion',
        sheetVersion: 7,
        sourceLibraryId: 'lib_1',
        moduleSheet: { identity: { name: 'Nim' } },
        derivedCache: { displayName: 'Nim', summary: ['Scout'] }
      })
    );

    expect(characters.get('pc_1')).toEqual(
      expect.objectContaining({
        campaignId: 'camp_b',
        systemModuleId: 'other-system',
        systemModuleVersion: '9.9.9',
        kind: 'companion',
        sheetVersion: 7,
        sourceLibraryId: 'lib_1',
        moduleSheet: { identity: { name: 'Nim' } },
        derivedCache: { displayName: 'Nim', summary: ['Scout'] }
      })
    );
    expect(timestampsOf(db, 'pc_1')?.createdAt).toBe(LONG_AGO);
    expect(timestampsOf(db, 'pc_1')?.updatedAt).not.toBe(LONG_AGO);

    // A later upsert without a source library or derived cache clears both.
    characters.upsert(character('pc_1'));

    expect(characters.get('pc_1')).toEqual(
      expect.objectContaining({ sourceLibraryId: undefined, derivedCache: {} })
    );
  });

  it('lists a campaign oldest first, by id among characters created at the same time', () => {
    const { db, characters } = seedRepository();
    characters.upsert(
      character('pc_b', { derivedCache: { displayName: 'Bram', summary: ['Fighter', 2] } })
    );
    characters.upsert(character('pc_a', { sourceLibraryId: 'lib_1' }));
    characters.upsert(
      character('pc_c', { derivedCache: { displayName: 3, summary: 'not a list' } })
    );
    characters.upsert(character('pc_other', { campaignId: 'camp_b' }));
    db.prepare('UPDATE runtime_characters SET created_at = ?').run(LONG_AGO);
    db.prepare(
      `UPDATE runtime_characters SET created_at = '1999-01-01 00:00:00' WHERE id = 'pc_c'`
    ).run();

    expect(characters.listByCampaign('camp_a')).toEqual([
      { id: 'pc_c' },
      { id: 'pc_a' },
      { id: 'pc_b' }
    ]);
    expect(characters.listSummaries('camp_a')).toEqual([
      { id: 'pc_c', kind: 'player', displayName: 'pc_c', summary: [], sourceLibraryId: undefined },
      { id: 'pc_a', kind: 'player', displayName: 'pc_a', summary: [], sourceLibraryId: 'lib_1' },
      {
        id: 'pc_b',
        kind: 'player',
        displayName: 'Bram',
        summary: ['Fighter', '2'],
        sourceLibraryId: undefined
      }
    ]);
    expect(characters.listByCampaign('camp_missing')).toEqual([]);
  });

  it('keeps the driver error of a character of an unknown campaign', () => {
    const { characters } = seedRepository();

    expect(() => {
      characters.upsert(character('pc_1', { campaignId: 'camp_missing' }));
    }).toThrow(
      expect.objectContaining({
        message: 'FOREIGN KEY constraint failed',
        ...sqliteError('SQLITE_CONSTRAINT_FOREIGNKEY')
      })
    );
  });

  it('names the column and the character when a stored JSON column is not an object', () => {
    const { db, characters } = seedRepository();
    characters.upsert(character('pc_1'));
    characters.upsert(character('pc_2'));
    db.prepare(`UPDATE runtime_characters SET module_sheet_json = '[1]' WHERE id = 'pc_1'`).run();
    db.prepare(`UPDATE runtime_characters SET derived_cache_json = '{' WHERE id = 'pc_2'`).run();

    expect(() => characters.get('pc_1')).toThrow(
      'Invalid module_sheet_json stored for runtime character pc_1: ✖ Invalid input: expected record, received array'
    );
    expect(() => characters.listSummaries('camp_a')).toThrow(
      /^Invalid derived_cache_json stored for runtime character pc_2: /
    );
  });

  it('writes inside the transaction the caller has open', () => {
    const { db, characters } = seedRepository();

    expect(() => {
      transactionRunnerOn(db).run(() => {
        characters.upsert(character('pc_1'));
        throw new Error('rolled back');
      });
    }).toThrow('rolled back');
    expect(characters.get('pc_1')).toBeNull();
  });
});
