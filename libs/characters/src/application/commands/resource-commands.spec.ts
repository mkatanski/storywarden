import { afterEach, describe, expect, it } from 'vitest';
import type { RuntimeSubjectRef } from '@storywarden/shared/domain';
import type { ResourceDefinition } from '../../domain/character-state.types';
import type {
  ResourceAmountChangeInput,
  SetResourceValueInput
} from '../../domain/runtime-subject-state.types';
import { charactersSystem } from '../../testing/characters-systems';
import { closeCharacters, openCharactersSpec } from '../../testing/characters-fixture';
import { seedEncounterEntity } from '../../testing/seed-encounter-entity';
import { GetRuntimeStateQuery } from '../queries/get-runtime-state.query';
import { RestoreResourceCommand } from './restore-resource.command';
import { SetResourceValueCommand } from './set-resource-value.command';
import { SpendResourceCommand } from './spend-resource.command';

// The behaviour specs of the resource commands, through the buses: spend, restore and set a
// subject's resources against the resource definitions of the campaign's pinned module.

afterEach(closeCharacters);

/** A module that defines `resources`. */
function systemWith(resources: ResourceDefinition[]) {
  return charactersSystem({ resources: { resources, recoveries: [] } });
}

const characterSubject: RuntimeSubjectRef = {
  kind: 'character',
  id: 'pc_1'
};

/**
 * The resource commands over `pc_1`, in scope with `stamina` 6/6 and `focus` 1/3, and `pc_2`, in
 * scope without resources.
 */
async function createContext() {
  const spec = await openCharactersSpec(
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
  );
  const resources = spec.providers.runtimeSubjectResources;

  spec.providers.characters.upsert({
    id: 'pc_2',
    campaignId: spec.campaign.campaignId,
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

  return { spec, service: commandsOf(spec) };
}

/** The resource commands and the state query, dispatched on the spec's buses in its session. */
function commandsOf(spec: Awaited<ReturnType<typeof openCharactersSpec>>) {
  const { commandBus, queryBus, session } = spec;

  return {
    listResources: async (subject: RuntimeSubjectRef) =>
      (await queryBus.execute(new GetRuntimeStateQuery(session, subject))).resources,
    spendResource: (input: ResourceAmountChangeInput) =>
      commandBus.execute(new SpendResourceCommand(session, input)),
    restoreResource: (input: ResourceAmountChangeInput) =>
      commandBus.execute(new RestoreResourceCommand(session, input)),
    setResourceValue: (input: SetResourceValueInput) =>
      commandBus.execute(new SetResourceValueCommand(session, input))
  };
}

describe('resource commands', () => {
  it('lists runtime resources for an explicit subject', async () => {
    const { service } = await createContext();

    await expect(service.listResources(characterSubject)).resolves.toEqual([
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

  it('spends, restores, and sets runtime resources through deterministic mutations', async () => {
    const { service } = await createContext();

    await expect(
      service.spendResource({
        subject: characterSubject,
        resourceId: 'stamina',
        amount: 2,
        reasonCode: 'cast_spell'
      })
    ).resolves.toEqual({
      subject: characterSubject,
      resourceId: 'stamina',
      changeKind: 'spent',
      before: { currentValue: 6, maxValue: 6 },
      after: { currentValue: 4, maxValue: 6 },
      reasonCode: 'cast_spell',
      visibility: 'public'
    });

    await expect(
      service.restoreResource({
        subject: characterSubject,
        resourceId: 'stamina',
        amount: 10,
        reasonCode: 'rest'
      })
    ).resolves.toEqual({
      subject: characterSubject,
      resourceId: 'stamina',
      changeKind: 'restored',
      before: { currentValue: 4, maxValue: 6 },
      after: { currentValue: 6, maxValue: 6 },
      reasonCode: 'rest',
      visibility: 'public'
    });

    await expect(
      service.setResourceValue({
        subject: characterSubject,
        resourceId: 'focus',
        value: 2,
        reasonCode: 'manual_adjustment'
      })
    ).resolves.toEqual({
      subject: characterSubject,
      resourceId: 'focus',
      changeKind: 'set',
      before: { currentValue: 1, maxValue: 3 },
      after: { currentValue: 2, maxValue: 3 },
      reasonCode: 'manual_adjustment',
      visibility: 'owner_audit'
    });
  });

  it('stores runtime resource state by encounter-entity subject ref', async () => {
    const spec = await openCharactersSpec(
      systemWith([
        {
          id: 'hit_points',
          visibility: 'public',
          initialValue: { kind: 'fixed', value: 11 },
          maxValue: { kind: 'fixed', value: 11 }
        }
      ])
    );
    const service = commandsOf(spec);
    const subject: RuntimeSubjectRef = {
      kind: 'encounter_entity',
      id: 'wolf_1'
    };

    seedEncounterEntity(spec.db, spec.providers.encounterEntities, {
      sessionId: spec.session.sessionId,
      id: subject.id
    });

    spec.providers.runtimeSubjectResources.upsert({
      subject,
      resourceId: 'hit_points',
      currentValue: 9,
      maxValue: 11,
      visibility: 'public'
    });

    await expect(service.listResources(subject)).resolves.toEqual([
      expect.objectContaining({
        subject,
        resourceId: 'hit_points',
        currentValue: 9,
        maxValue: 11,
        visibility: 'public'
      })
    ]);
  });

  it('spends a resource of an encounter-entity subject', async () => {
    const spec = await openCharactersSpec(
      systemWith([
        {
          id: 'stamina',
          visibility: 'public',
          initialValue: { kind: 'fixed', value: 2 },
          maxValue: { kind: 'fixed', value: 6 }
        }
      ])
    );
    const service = commandsOf(spec);
    const subject: RuntimeSubjectRef = { kind: 'encounter_entity', id: 'wolf_1' };

    seedEncounterEntity(spec.db, spec.providers.encounterEntities, {
      sessionId: spec.session.sessionId,
      id: subject.id
    });

    spec.providers.runtimeSubjectResources.upsert({
      subject,
      resourceId: 'stamina',
      currentValue: 3,
      maxValue: 6,
      visibility: 'public'
    });

    await expect(
      service.spendResource({
        subject,
        resourceId: 'stamina',
        amount: 1,
        reasonCode: 'bite'
      })
    ).resolves.toEqual(
      expect.objectContaining({
        subject,
        resourceId: 'stamina',
        after: { currentValue: 2, maxValue: 6 }
      })
    );
  });

  it('rejects invalid resource mutations', async () => {
    const { service } = await createContext();

    await expect(
      service.spendResource({
        subject: characterSubject,
        resourceId: 'stamina',
        amount: 0,
        reasonCode: 'invalid'
      })
    ).rejects.toThrow(/amount must be a positive integer/);

    await expect(
      service.spendResource({
        subject: characterSubject,
        resourceId: 'stamina',
        amount: 7,
        reasonCode: 'invalid'
      })
    ).rejects.toThrow(/Cannot spend 7 from stamina/);

    await expect(
      service.restoreResource({
        subject: characterSubject,
        resourceId: 'missing',
        amount: 1,
        reasonCode: 'invalid'
      })
    ).rejects.toThrow(/Unknown resource definition/);

    await expect(
      service.setResourceValue({
        subject: characterSubject,
        resourceId: 'focus',
        value: 4,
        reasonCode: 'invalid'
      })
    ).rejects.toThrow(/value must be between 0 and 3/);

    await expect(
      service.spendResource({
        subject: characterSubject,
        resourceId: 'unknown',
        amount: 1,
        reasonCode: 'invalid'
      })
    ).rejects.toThrow(/Unknown resource definition/);

    await expect(
      service.restoreResource({
        subject: {
          kind: 'character',
          id: 'pc_2'
        },
        resourceId: 'stamina',
        amount: 1,
        reasonCode: 'invalid'
      })
    ).rejects.toThrow(/runtime resource row/);
  });

  it('rejects blank reason codes before mutating resources', async () => {
    const { service } = await createContext();

    await expect(
      service.spendResource({
        subject: characterSubject,
        resourceId: 'stamina',
        amount: 1,
        reasonCode: '   '
      })
    ).rejects.toThrow(/reasonCode must be a non-empty string/);
  });
});
