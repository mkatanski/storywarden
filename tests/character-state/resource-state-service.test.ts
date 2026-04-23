import { describe, expect, it } from 'vitest';
import { createCharacterRepository } from '../../src/db/repositories/character-repository.js';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository.js';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createRuntimeSubjectResourceRepository } from '../../src/db/repositories/runtime-subject-resource-repository.js';
import { createResourceStateService } from '../../src/character-state/resource-state-service.js';
import type { RuntimeSubjectRef } from '../../src/runtime-subjects/types.js';

const characterSubject: RuntimeSubjectRef = {
  kind: 'character',
  id: 'pc_1'
};

function createContext() {
  const db = createDatabase(':memory:');
  runMigrations(db);

  const campaigns = createCampaignRepository(db);
  const characters = createCharacterRepository(db);
  const resources = createRuntimeSubjectResourceRepository(db);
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
    subject: characterSubject,
    resourceId: 'stamina',
    currentValue: 6,
    maxValue: 6,
    visibility: 'public'
  });

  resources.upsert({
    subject: characterSubject,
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
  it('lists runtime resources for an explicit subject', () => {
    const { service } = createContext();

    expect(service.listResources(characterSubject)).toEqual([
      expect.objectContaining({
        subject: characterSubject,
        resourceId: 'focus',
        currentValue: 1,
        maxValue: 3,
        visibility: 'owner_audit'
      }),
      expect.objectContaining({
        subject: characterSubject,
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
        subject: characterSubject,
        resourceId: 'stamina',
        amount: 2,
        reasonCode: 'cast_spell'
      })
    ).toEqual({
      characterId: 'pc_1',
      subject: characterSubject,
      resourceId: 'stamina',
      changeKind: 'spent',
      before: { currentValue: 6, maxValue: 6 },
      after: { currentValue: 4, maxValue: 6 },
      reasonCode: 'cast_spell',
      visibility: 'public'
    });

    expect(
      service.restoreResource({
        subject: characterSubject,
        resourceId: 'stamina',
        amount: 10,
        reasonCode: 'rest'
      })
    ).toEqual({
      characterId: 'pc_1',
      subject: characterSubject,
      resourceId: 'stamina',
      changeKind: 'restored',
      before: { currentValue: 4, maxValue: 6 },
      after: { currentValue: 6, maxValue: 6 },
      reasonCode: 'rest',
      visibility: 'public'
    });

    expect(
      service.setResourceValue({
        subject: characterSubject,
        resourceId: 'focus',
        value: 2,
        reasonCode: 'manual_adjustment'
      })
    ).toEqual({
      characterId: 'pc_1',
      subject: characterSubject,
      resourceId: 'focus',
      changeKind: 'set',
      before: { currentValue: 1, maxValue: 3 },
      after: { currentValue: 2, maxValue: 3 },
      reasonCode: 'manual_adjustment',
      visibility: 'owner_audit'
    });
  });

  it('stores runtime resource state by encounter-entity subject ref', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const resourceRepo = createRuntimeSubjectResourceRepository(db);
    const service = createResourceStateService({
      resourceRepo,
      resources: [
        {
          id: 'hit_points',
          visibility: 'public',
          initialValue: { kind: 'fixed', value: 11 },
          maxValue: { kind: 'fixed', value: 11 }
        }
      ]
    });
    const subject: RuntimeSubjectRef = {
      kind: 'encounter_entity',
      id: 'wolf_1'
    };

    resourceRepo.upsert({
      subject,
      resourceId: 'hit_points',
      currentValue: 9,
      maxValue: 11,
      visibility: 'public'
    });

    expect(service.listResources(subject)).toEqual([
      expect.objectContaining({
        subject,
        resourceId: 'hit_points',
        currentValue: 9,
        maxValue: 11,
        visibility: 'public'
      })
    ]);
  });

  it('rejects invalid resource mutations', () => {
    const { service } = createContext();

    expect(() =>
      service.spendResource({
        subject: characterSubject,
        resourceId: 'stamina',
        amount: 0,
        reasonCode: 'invalid'
      })
    ).toThrow(/amount must be a positive integer/);

    expect(() =>
      service.spendResource({
        subject: characterSubject,
        resourceId: 'stamina',
        amount: 7,
        reasonCode: 'invalid'
      })
    ).toThrow(/Cannot spend 7 from stamina/);

    expect(() =>
      service.restoreResource({
        subject: characterSubject,
        resourceId: 'missing',
        amount: 1,
        reasonCode: 'invalid'
      })
    ).toThrow(/Unknown resource definition/);

    expect(() =>
      service.setResourceValue({
        subject: characterSubject,
        resourceId: 'focus',
        value: 4,
        reasonCode: 'invalid'
      })
    ).toThrow(/value must be between 0 and 3/);

    expect(() =>
      service.spendResource({
        subject: characterSubject,
        resourceId: 'unknown',
        amount: 1,
        reasonCode: 'invalid'
      })
    ).toThrow(/Unknown resource definition/);

    expect(() =>
      service.restoreResource({
        subject: {
          kind: 'character',
          id: 'pc_2'
        },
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
        subject: characterSubject,
        resourceId: 'stamina',
        amount: 1,
        reasonCode: '   '
      })
    ).toThrow(/reasonCode must be a non-empty string/);
  });
});
