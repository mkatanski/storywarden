import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { CharacterScope } from './characters/character-scope';
import { CharacterRepository } from './ports/character.repository';
import type { EncounterEntity } from '../domain/encounter-entity';
import { EncounterEntityRepository } from './ports/encounter-entity.repository';
import type {
  CharacterIdRow,
  CharacterSummary,
  StoredRuntimeCharacter
} from '../domain/character.types';
import type { InstantiatedEncounterEntity } from '../domain/encounter-entity.types';
import { charactersCampaign } from '../testing/characters-contexts';
import { RuntimeSubjectSheets } from './runtime-subject-sheets';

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

function entity(
  id: string,
  status: InstantiatedEncounterEntity['status']
): InstantiatedEncounterEntity {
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

/** The stored characters: only `hero`. */
class HeroRepository extends CharacterRepository {
  override upsert(): void {
    throw new Error('The sheets only read characters.');
  }

  override get(id: string): StoredRuntimeCharacter | null {
    return id === hero.id ? hero : null;
  }

  override listByCampaign(): CharacterIdRow[] {
    return [{ id: hero.id }];
  }

  override listSummaries(): CharacterSummary[] {
    return [];
  }
}

/** The stored encounter entities: `wolf_1`, active, and `wolf_2`, removed. */
class WolfRepository extends EncounterEntityRepository {
  override load(): EncounterEntity | null {
    throw new Error('The sheets only read encounter entities.');
  }

  override save(): void {
    throw new Error('The sheets only read encounter entities.');
  }

  override create(): InstantiatedEncounterEntity {
    throw new Error('The sheets only read encounter entities.');
  }

  override get(id: string): InstantiatedEncounterEntity | null {
    return id === 'wolf_1'
      ? entity('wolf_1', 'active')
      : id === 'wolf_2'
        ? entity('wolf_2', 'removed')
        : null;
  }

  override listByEncounter(): InstantiatedEncounterEntity[] {
    return [entity('wolf_1', 'active'), entity('wolf_2', 'removed')];
  }

  override markRemoved(): InstantiatedEncounterEntity | null {
    throw new Error('The sheets only read encounter entities.');
  }
}

const campaign = charactersCampaign(hero.campaignId);

describe('RuntimeSubjectSheets', () => {
  const sheets = new RuntimeSubjectSheets(
    new CharacterScope(new HeroRepository()),
    new WolfRepository()
  );

  it('finds a scoped character by id', () => {
    expect(sheets.find(campaign, { kind: 'character', id: 'pc_1' })).toBe(hero);
    expect(sheets.find(campaign, { kind: 'character', id: 'pc_other' })).toBeNull();
  });

  it('reads an active encounter entity with its module state as the sheet', () => {
    expect(sheets.find(campaign, { kind: 'encounter_entity', id: 'wolf_1' })).toEqual({
      moduleSheet: { hp: 11 },
      derivedCache: {}
    });
  });

  it('finds no removed or missing encounter entity', () => {
    expect(sheets.find(campaign, { kind: 'encounter_entity', id: 'wolf_2' })).toBeNull();
    expect(sheets.find(campaign, { kind: 'encounter_entity', id: 'wolf_3' })).toBeNull();
  });
});
