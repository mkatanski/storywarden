import { describe, expect, it } from 'vitest';
import { DrizzleCharacterRepository } from '../../infrastructure/persistence/drizzle-character.repository';
import { drizzleDatabaseOn, seedCampaign } from '@storywarden/core/testing';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { DrizzleRuntimeSubjectResourceRepository } from '../../infrastructure/persistence/drizzle-runtime-subject-resource.repository';
import { ResourceStateService } from './resource-state.service';
import type { RuntimeSubjectRef } from '@storywarden/shared/domain';
import type { ResourceDefinition } from '../../domain/character-state.types';
import { charactersCampaign } from '../../testing/characters-contexts';
import { charactersSystem, StaticCharactersSystemSource } from '../../testing/characters-systems';

/** The campaign the calls name; the service reads only its pin, `example-fantasy@0.2.0`. */
const campaign = charactersCampaign('campaign-1');

/** The system source of a module that defines `resources`. */
function systemWith(resources: ResourceDefinition[]) {
  return new StaticCharactersSystemSource(
    charactersSystem({ resources: { resources, recoveries: [] } })
  );
}

const characterSubject: RuntimeSubjectRef = {
  kind: 'character',
  id: 'pc_1'
};

function createContext() {
  const db = createDatabase(':memory:');
  runMigrations(db);

  const drizzle = drizzleDatabaseOn(db);
  const characters = new DrizzleCharacterRepository(drizzle);
  const resources = new DrizzleRuntimeSubjectResourceRepository(drizzle);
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
    service: new ResourceStateService(
      resources,
      systemWith([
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
      ])
    )
  };
}

describe('ResourceStateService', () => {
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
      service.spendResource(campaign, {
        subject: characterSubject,
        resourceId: 'stamina',
        amount: 2,
        reasonCode: 'cast_spell'
      })
    ).toEqual({
      subject: characterSubject,
      resourceId: 'stamina',
      changeKind: 'spent',
      before: { currentValue: 6, maxValue: 6 },
      after: { currentValue: 4, maxValue: 6 },
      reasonCode: 'cast_spell',
      visibility: 'public'
    });

    expect(
      service.restoreResource(campaign, {
        subject: characterSubject,
        resourceId: 'stamina',
        amount: 10,
        reasonCode: 'rest'
      })
    ).toEqual({
      subject: characterSubject,
      resourceId: 'stamina',
      changeKind: 'restored',
      before: { currentValue: 4, maxValue: 6 },
      after: { currentValue: 6, maxValue: 6 },
      reasonCode: 'rest',
      visibility: 'public'
    });

    expect(
      service.setResourceValue(campaign, {
        subject: characterSubject,
        resourceId: 'focus',
        value: 2,
        reasonCode: 'manual_adjustment'
      })
    ).toEqual({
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
    const resourceRepo = new DrizzleRuntimeSubjectResourceRepository(drizzleDatabaseOn(db));
    const service = new ResourceStateService(
      resourceRepo,
      systemWith([
        {
          id: 'hit_points',
          visibility: 'public',
          initialValue: { kind: 'fixed', value: 11 },
          maxValue: { kind: 'fixed', value: 11 }
        }
      ])
    );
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

  it('spends a resource of an encounter-entity subject', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);
    const resourceRepo = new DrizzleRuntimeSubjectResourceRepository(drizzleDatabaseOn(db));
    const service = new ResourceStateService(
      resourceRepo,
      systemWith([
        {
          id: 'stamina',
          visibility: 'public',
          initialValue: { kind: 'fixed', value: 2 },
          maxValue: { kind: 'fixed', value: 6 }
        }
      ])
    );
    const subject: RuntimeSubjectRef = { kind: 'encounter_entity', id: 'wolf_1' };

    resourceRepo.upsert({
      subject,
      resourceId: 'stamina',
      currentValue: 3,
      maxValue: 6,
      visibility: 'public'
    });

    expect(
      service.spendResource(campaign, {
        subject,
        resourceId: 'stamina',
        amount: 1,
        reasonCode: 'bite'
      })
    ).toEqual(
      expect.objectContaining({
        subject,
        resourceId: 'stamina',
        after: { currentValue: 2, maxValue: 6 }
      })
    );
  });

  it('rejects invalid resource mutations', () => {
    const { service } = createContext();

    expect(() =>
      service.spendResource(campaign, {
        subject: characterSubject,
        resourceId: 'stamina',
        amount: 0,
        reasonCode: 'invalid'
      })
    ).toThrow(/amount must be a positive integer/);

    expect(() =>
      service.spendResource(campaign, {
        subject: characterSubject,
        resourceId: 'stamina',
        amount: 7,
        reasonCode: 'invalid'
      })
    ).toThrow(/Cannot spend 7 from stamina/);

    expect(() =>
      service.restoreResource(campaign, {
        subject: characterSubject,
        resourceId: 'missing',
        amount: 1,
        reasonCode: 'invalid'
      })
    ).toThrow(/Unknown resource definition/);

    expect(() =>
      service.setResourceValue(campaign, {
        subject: characterSubject,
        resourceId: 'focus',
        value: 4,
        reasonCode: 'invalid'
      })
    ).toThrow(/value must be between 0 and 3/);

    expect(() =>
      service.spendResource(campaign, {
        subject: characterSubject,
        resourceId: 'unknown',
        amount: 1,
        reasonCode: 'invalid'
      })
    ).toThrow(/Unknown resource definition/);

    expect(() =>
      service.restoreResource(campaign, {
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
      service.spendResource(campaign, {
        subject: characterSubject,
        resourceId: 'stamina',
        amount: 1,
        reasonCode: '   '
      })
    ).toThrow(/reasonCode must be a non-empty string/);
  });
});
