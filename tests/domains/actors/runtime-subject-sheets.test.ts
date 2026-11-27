import { describe, it } from 'vitest';
import { expect } from '../../support/expect.js';
import type { CharacterScope } from '#domains/actors/characters/character-scope.js';
import type { StoredRuntimeCharacter } from '#domains/actors/characters/character-repository.js';
import type { EncounterEntityRepository } from '#domains/actors/encounter-entities/encounter-entity-repository.js';
import type { InstantiatedEncounterEntity } from '#domains/actors/encounter-entities/types.js';
import { RuntimeSubjectSheets } from '#domains/actors/runtime-subject-sheets.js';

const hero: StoredRuntimeCharacter = {
  id: 'pc_1',
  campaignId: 'campaign-1',
  systemModuleId: 'example-fantasy',
  systemModuleVersion: '0.2.0',
  kind: 'player',
  sheetVersion: 1,
  sourceLibraryId: undefined,
  moduleSheet: { name: 'Hero' },
  derivedCache: { checks: {} },
  moduleSheetJson: '{"name":"Hero"}',
  derivedCacheJson: '{"checks":{}}'
};

function entity(id: string, status: InstantiatedEncounterEntity['status']) {
  return {
    id,
    encounterId: 'enc_1',
    blueprintRef: { kind: 'creature', id: 'wolf' },
    displayName: 'Wolf',
    summary: ['Beast'],
    moduleState: { hp: 11 },
    status,
    createdAt: '2026-11-27T10:00:00.000Z',
    updatedAt: '2026-11-27T10:00:00.000Z'
  };
}

const characters: Pick<CharacterScope, 'find'> = {
  find: (id) => (id === hero.id ? hero : null)
};
const entities: Pick<EncounterEntityRepository, 'get'> = {
  get: (id) =>
    id === 'wolf_1'
      ? entity('wolf_1', 'active')
      : id === 'wolf_2'
        ? entity('wolf_2', 'removed')
        : null
};

describe('RuntimeSubjectSheets', () => {
  const sheets = new RuntimeSubjectSheets(characters, entities);

  it('finds a scoped character by id', () => {
    expect(sheets.find({ kind: 'character', id: 'pc_1' })).toBe(hero);
    expect(sheets.find({ kind: 'character', id: 'pc_other' })).toBeNull();
  });

  it('reads an active encounter entity with its module state as the sheet', () => {
    expect(sheets.find({ kind: 'encounter_entity', id: 'wolf_1' })).toEqual({
      moduleSheet: { hp: 11 },
      derivedCache: {}
    });
  });

  it('finds no removed or missing encounter entity', () => {
    expect(sheets.find({ kind: 'encounter_entity', id: 'wolf_2' })).toBeNull();
    expect(sheets.find({ kind: 'encounter_entity', id: 'wolf_3' })).toBeNull();
  });
});
