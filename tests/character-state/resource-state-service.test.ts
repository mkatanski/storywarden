import { describe, expect, it } from 'vitest';
import { createCharacterRepository } from '../../src/db/repositories/character-repository.js';
import { createCharacterResourceRepository } from '../../src/db/repositories/character-resource-repository.js';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository.js';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createResourceStateService } from '../../src/character-state/resource-state-service.js';

function createContext() {
  const db = createDatabase(':memory:');
  runMigrations(db);

  const campaigns = createCampaignRepository(db);
  const characters = createCharacterRepository(db);
  const resources = createCharacterResourceRepository(db);
  const campaignId = campaigns.create({
    name: 'Ashfall',
    playMode: 'solo'
  });

  characters.upsert({
    id: 'pc_1',
    campaignId,
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    kind: 'player',
    sheetVersion: 1,
    moduleSheet: {},
    derivedCache: {}
  });

  resources.upsert({
    characterId: 'pc_1',
    resourceId: 'stamina',
    currentValue: 6,
    maxValue: 6,
    visibility: 'public'
  });

  resources.upsert({
    characterId: 'pc_1',
    resourceId: 'focus',
    currentValue: 1,
    maxValue: 3,
    visibility: 'owner_audit'
  });

  return {
    resourceRepo: resources,
    service: createResourceStateService({
      resourceRepo: resources,
      resources: [
        {
          id: 'stamina',
          visibility: 'public',
          initialValue: { kind: 'fixed', value: 6 },
          maxValue: { kind: 'fixed', value: 6 }
        },
        {
          id: 'focus',
          visibility: 'owner_audit',
          initialValue: { kind: 'fixed', value: 1 },
          maxValue: { kind: 'fixed', value: 3 }
        }
      ]
    })
  };
}

describe('createResourceStateService', () => {
  it('lists runtime resources for a character', () => {
    const { service } = createContext();

    expect(service.listCharacterResources('pc_1')).toEqual([
      expect.objectContaining({
        characterId: 'pc_1',
        resourceId: 'focus',
        currentValue: 1,
        maxValue: 3,
        visibility: 'owner_audit'
      }),
      expect.objectContaining({
        characterId: 'pc_1',
        resourceId: 'stamina',
        currentValue: 6,
        maxValue: 6,
        visibility: 'public'
      })
    ]);
  });

  it('spends, restores, and sets runtime resources through deterministic mutations', () => {
    const { service } = createContext();

    expect(
      service.spendResource({
        characterId: 'pc_1',
        resourceId: 'stamina',
        amount: 2,
        reasonCode: 'cast_spell'
      })
    ).toEqual({
      characterId: 'pc_1',
      resourceId: 'stamina',
      changeKind: 'spent',
      before: { currentValue: 6, maxValue: 6 },
      after: { currentValue: 4, maxValue: 6 },
      reasonCode: 'cast_spell',
      visibility: 'public'
    });

    expect(
      service.restoreResource({
        characterId: 'pc_1',
        resourceId: 'stamina',
        amount: 10,
        reasonCode: 'rest'
      })
    ).toEqual({
      characterId: 'pc_1',
      resourceId: 'stamina',
      changeKind: 'restored',
      before: { currentValue: 4, maxValue: 6 },
      after: { currentValue: 6, maxValue: 6 },
      reasonCode: 'rest',
      visibility: 'public'
    });

    expect(
      service.setResourceValue({
        characterId: 'pc_1',
        resourceId: 'focus',
        value: 2,
        reasonCode: 'manual_adjustment'
      })
    ).toEqual({
      characterId: 'pc_1',
      resourceId: 'focus',
      changeKind: 'set',
      before: { currentValue: 1, maxValue: 3 },
      after: { currentValue: 2, maxValue: 3 },
      reasonCode: 'manual_adjustment',
      visibility: 'owner_audit'
    });
  });

  it('rejects invalid resource mutations', () => {
    const { service } = createContext();

    expect(() =>
      service.spendResource({
        characterId: 'pc_1',
        resourceId: 'stamina',
        amount: 0,
        reasonCode: 'invalid'
      })
    ).toThrow(/amount must be a positive integer/);

    expect(() =>
      service.spendResource({
        characterId: 'pc_1',
        resourceId: 'stamina',
        amount: 7,
        reasonCode: 'invalid'
      })
    ).toThrow(/Cannot spend 7 from stamina/);

    expect(() =>
      service.restoreResource({
        characterId: 'pc_1',
        resourceId: 'missing',
        amount: 1,
        reasonCode: 'invalid'
      })
    ).toThrow(/Unknown resource definition/);

    expect(() =>
      service.setResourceValue({
        characterId: 'pc_1',
        resourceId: 'focus',
        value: 4,
        reasonCode: 'invalid'
      })
    ).toThrow(/value must be between 0 and 3/);

    expect(() =>
      service.spendResource({
        characterId: 'pc_1',
        resourceId: 'unknown',
        amount: 1,
        reasonCode: 'invalid'
      })
    ).toThrow(/Unknown resource definition/);

    expect(() =>
      service.restoreResource({
        characterId: 'pc_2',
        resourceId: 'stamina',
        amount: 1,
        reasonCode: 'invalid'
      })
    ).toThrow(/runtime resource row/);
  });

  it('rejects blank reason codes before mutating resources', () => {
    const { service } = createContext();

    expect(() =>
      service.spendResource({
        characterId: 'pc_1',
        resourceId: 'stamina',
        amount: 1,
        reasonCode: '   '
      })
    ).toThrow(/reasonCode must be a non-empty string/);
  });
});
