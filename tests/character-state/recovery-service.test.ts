import { describe, expect, it } from 'vitest';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository.js';
import { createCharacterRepository } from '../../src/db/repositories/character-repository.js';
import { createCharacterEffectRepository } from '../../src/db/repositories/character-effect-repository.js';
import { createCharacterResourceRepository } from '../../src/db/repositories/character-resource-repository.js';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createEffectStateService } from '../../src/character-state/effect-state-service.js';
import { createRecoveryService } from '../../src/character-state/recovery-service.js';
import { createResourceStateService } from '../../src/character-state/resource-state-service.js';

function createTransactionRunner(db: Pick<ReturnType<typeof createDatabase>, 'transaction'>) {
  return <T>(work: () => T) => db.transaction(work)();
}

function seedService() {
  const db = createDatabase(':memory:');
  runMigrations(db);

  const campaigns = createCampaignRepository(db);
  const characters = createCharacterRepository(db);
  const resourceRepo = createCharacterResourceRepository(db);
  const effectRepo = createCharacterEffectRepository(db);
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
    moduleSheet: {
      identity: { name: 'Nim', archetype: 'Scout' },
      narrative: { origin: 'Road warden camp' },
      mechanics: { core: { focus: 'awareness' } }
    },
    derivedCache: {}
  });

  resourceRepo.upsert({
    characterId: 'pc_1',
    resourceId: 'stamina',
    currentValue: 2,
    maxValue: 6,
    visibility: 'public'
  });

  resourceRepo.upsert({
    characterId: 'pc_1',
    resourceId: 'focus',
    currentValue: 1,
    maxValue: 3,
    visibility: 'owner_audit'
  });

  resourceRepo.upsert({
    characterId: 'pc_1',
    resourceId: 'resolve',
    currentValue: 4,
    maxValue: 5,
    visibility: 'public'
  });

  effectRepo.create({
    id: 'fx_1',
    characterId: 'pc_1',
    effectId: 'lingering_silence',
    status: 'active',
    visibility: 'gm_hidden',
    durationJson: JSON.stringify({ kind: 'indefinite' }),
    stateJson: JSON.stringify({ source: 'mist' }),
    appliedAt: '2026-04-19T10:00:00.000Z'
  });

  effectRepo.create({
    id: 'fx_2',
    characterId: 'pc_1',
    effectId: 'lingering_silence',
    status: 'active',
    visibility: 'gm_hidden',
    durationJson: JSON.stringify({ kind: 'indefinite' }),
    stateJson: JSON.stringify({ source: 'echo' }),
    appliedAt: '2026-04-19T10:01:00.000Z'
  });

  effectRepo.create({
    id: 'fx_3',
    characterId: 'pc_1',
    effectId: 'watchful_focus',
    status: 'active',
    visibility: 'public',
    exclusiveSlotKey: 'focus',
    durationJson: JSON.stringify({
      kind: 'step_count',
      counter: 'round',
      remaining: 10
    }),
    stateJson: JSON.stringify({ stacks: 2 }),
    appliedAt: '2026-04-19T10:02:00.000Z'
  });

  const service = createRecoveryService({
    recoveries: [
      {
        id: 'breather',
        requirements: {
          minimumElapsed: {
            unit: 'minute',
            amount: 10
          },
          interruptionsInvalidate: true
        },
        resourceChanges: [
          {
            resourceId: 'stamina',
            mode: 'restore_to_max'
          },
          {
            resourceId: 'focus',
            mode: 'restore_by_amount',
            amount: 2
          },
          {
            resourceId: 'resolve',
            mode: 'set_to_value',
            value: 2
          }
        ],
        effectChanges: [
          {
            effectId: 'lingering_silence',
            mode: 'remove_active'
          }
        ]
      },
      {
        id: 'unstable_breather',
        requirements: {
          minimumElapsed: {
            unit: 'minute',
            amount: 10
          },
          interruptionsInvalidate: false
        },
        resourceChanges: [
          {
            resourceId: 'stamina',
            mode: 'restore_by_amount',
            amount: 1
          },
          {
            resourceId: 'focus',
            mode: 'set_to_value',
            value: 99
          }
        ],
        effectChanges: []
      }
    ],
    resourceDefinitions: [
      {
        id: 'stamina'
      },
      {
        id: 'focus'
      },
      {
        id: 'resolve'
      }
    ],
    effectDefinitions: [
      {
        id: 'lingering_silence'
      },
      {
        id: 'watchful_focus'
      }
    ],
    resourceService: createResourceStateService({
      resourceRepo,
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
        },
        {
          id: 'resolve',
          visibility: 'public',
          initialValue: { kind: 'fixed', value: 4 },
          maxValue: { kind: 'fixed', value: 5 }
        }
      ]
    }),
    effectService: createEffectStateService({
      effectRepo,
      effectDefinitions: [
        {
          id: 'lingering_silence',
          visibility: 'gm_hidden',
          exclusiveBehavior: 'reject',
          duration: {
            kind: 'indefinite'
          }
        },
        {
          id: 'watchful_focus',
          visibility: 'public',
          exclusiveSlotKey: 'focus',
          exclusiveBehavior: 'supersede',
          duration: {
            kind: 'step_count',
            counter: 'round',
            amount: 10
          }
        }
      ]
    }),
    transaction: createTransactionRunner(db)
  });

  return {
    service,
    resourceRepo,
    effectRepo
  };
}

describe('createRecoveryService', () => {
  it('applies a valid recovery and removes matching active effects', () => {
    const { service, resourceRepo, effectRepo } = seedService();

    const result = service.applyRecovery({
      characterId: 'pc_1',
      recoveryId: 'breather',
      context: {
        elapsed: {
          unit: 'minute',
          amount: 10
        },
        interrupted: false
      },
      reasonCode: '  downtime  '
    });

    expect(result).toEqual({
      characterId: 'pc_1',
      subject: {
        kind: 'character',
        id: 'pc_1'
      },
      recoveryId: 'breather',
      reasonCode: 'downtime',
      resourceChanges: [
        expect.objectContaining({
          resourceId: 'stamina',
          changeKind: 'restored',
          before: {
            currentValue: 2,
            maxValue: 6
          },
          after: {
            currentValue: 6,
            maxValue: 6
          }
        }),
        expect.objectContaining({
          resourceId: 'focus',
          changeKind: 'restored',
          before: {
            currentValue: 1,
            maxValue: 3
          },
          after: {
            currentValue: 3,
            maxValue: 3
          }
        }),
        expect.objectContaining({
          resourceId: 'resolve',
          changeKind: 'set',
          before: {
            currentValue: 4,
            maxValue: 5
          },
          after: {
            currentValue: 2,
            maxValue: 5
          }
        })
      ],
      effectChanges: [
        expect.objectContaining({
          effectStateId: 'fx_1',
          effectId: 'lingering_silence',
          changeKind: 'removed',
          reasonCode: 'downtime'
        }),
        expect.objectContaining({
          effectStateId: 'fx_2',
          effectId: 'lingering_silence',
          changeKind: 'removed',
          reasonCode: 'downtime'
        })
      ]
    });

    expect(resourceRepo.get('pc_1', 'stamina')).toMatchObject({
      currentValue: 6,
      maxValue: 6
    });
    expect(resourceRepo.get('pc_1', 'focus')).toMatchObject({
      currentValue: 3,
      maxValue: 3
    });
    expect(resourceRepo.get('pc_1', 'resolve')).toMatchObject({
      currentValue: 2,
      maxValue: 5
    });
    expect(effectRepo.get('fx_1')).toMatchObject({
      status: 'removed'
    });
    expect(effectRepo.get('fx_2')).toMatchObject({
      status: 'removed'
    });
    expect(effectRepo.get('fx_3')).toMatchObject({
      status: 'active'
    });
  });

  it('rejects recovery definitions that reference unknown module resources', () => {
    expect(() =>
      createRecoveryService({
        recoveries: [
          {
            id: 'breather',
            requirements: {
              minimumElapsed: {
                unit: 'minute',
                amount: 10
              },
              interruptionsInvalidate: true
            },
            resourceChanges: [
              {
                resourceId: 'missing_resource',
                mode: 'restore_to_max'
              }
            ],
            effectChanges: []
          }
        ],
        resourceDefinitions: [
          {
            id: 'stamina'
          }
        ],
        effectDefinitions: [
          {
            id: 'lingering_silence'
          }
        ],
        resourceService: {
          listResources() {
            return [];
          },
          listCharacterResources() {
            return [];
          },
          restoreResource() {
            throw new Error('not used');
          },
          setResourceValue() {
            throw new Error('not used');
          }
        },
        effectService: {
          listEffects() {
            return [];
          },
          listCharacterEffects() {
            return [];
          },
          removeEffect() {
            throw new Error('not used');
          }
        },
        transaction: (work) => work()
      })
    ).toThrow(/Unknown resource definition: missing_resource/);
  });

  it('rejects recovery definitions that reference unknown module effects', () => {
    expect(() =>
      createRecoveryService({
        recoveries: [
          {
            id: 'breather',
            requirements: {
              minimumElapsed: {
                unit: 'minute',
                amount: 10
              },
              interruptionsInvalidate: true
            },
            resourceChanges: [],
            effectChanges: [
              {
                effectId: 'missing_effect',
                mode: 'remove_active'
              }
            ]
          }
        ],
        resourceDefinitions: [
          {
            id: 'stamina'
          }
        ],
        effectDefinitions: [
          {
            id: 'lingering_silence'
          }
        ],
        resourceService: {
          listResources() {
            return [];
          },
          listCharacterResources() {
            return [];
          },
          restoreResource() {
            throw new Error('not used');
          },
          setResourceValue() {
            throw new Error('not used');
          }
        },
        effectService: {
          listEffects() {
            return [];
          },
          listCharacterEffects() {
            return [];
          },
          removeEffect() {
            throw new Error('not used');
          }
        },
        transaction: (work) => work()
      })
    ).toThrow(/Unknown effect definition: missing_effect/);
  });

  it('rejects unknown recovery definitions', () => {
    const { service } = seedService();

    expect(() =>
      service.applyRecovery({
        characterId: 'pc_1',
        recoveryId: 'missing_recovery',
        context: {
          elapsed: {
            unit: 'minute',
            amount: 10
          },
          interrupted: false
        },
        reasonCode: 'downtime'
      })
    ).toThrow(/Unknown recovery definition/);
  });

  it('rejects recovery contexts with the wrong elapsed unit', () => {
    const { service } = seedService();

    expect(() =>
      service.applyRecovery({
        characterId: 'pc_1',
        recoveryId: 'breather',
        context: {
          elapsed: {
            unit: 'hour',
            amount: 10
          },
          interrupted: false
        },
        reasonCode: 'downtime'
      })
    ).toThrow(/Recovery unit mismatch/i);
  });

  it('rejects recovery contexts that do not meet the minimum elapsed amount', () => {
    const { service } = seedService();

    expect(() =>
      service.applyRecovery({
        characterId: 'pc_1',
        recoveryId: 'breather',
        context: {
          elapsed: {
            unit: 'minute',
            amount: 9
          },
          interrupted: false
        },
        reasonCode: 'downtime'
      })
    ).toThrow(/minimum elapsed/i);
  });

  it('rejects interrupted recoveries when interruptions invalidate them', () => {
    const { service } = seedService();

    expect(() =>
      service.applyRecovery({
        characterId: 'pc_1',
        recoveryId: 'breather',
        context: {
          elapsed: {
            unit: 'minute',
            amount: 10
          },
          interrupted: true
        },
        reasonCode: 'downtime'
      })
    ).toThrow(/interrupted/i);
  });

  it('rolls back earlier mutations when a later recovery change fails', () => {
    const { service, resourceRepo, effectRepo } = seedService();

    expect(() =>
      service.applyRecovery({
        characterId: 'pc_1',
        recoveryId: 'unstable_breather',
        context: {
          elapsed: {
            unit: 'minute',
            amount: 10
          },
          interrupted: false
        },
        reasonCode: 'downtime'
      })
    ).toThrow(/value must be between 0 and 3/);

    expect(resourceRepo.get('pc_1', 'stamina')).toMatchObject({
      currentValue: 2,
      maxValue: 6
    });
    expect(resourceRepo.get('pc_1', 'focus')).toMatchObject({
      currentValue: 1,
      maxValue: 3
    });
    expect(effectRepo.get('fx_1')).toMatchObject({
      status: 'active'
    });
    expect(effectRepo.get('fx_2')).toMatchObject({
      status: 'active'
    });
  });

  it('rolls back resource changes when effect removal fails after them', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const characters = createCharacterRepository(db);
    const resourceRepo = createCharacterResourceRepository(db);
    const effectRepo = createCharacterEffectRepository(db);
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
      moduleSheet: {
        identity: { name: 'Nim', archetype: 'Scout' },
        narrative: { origin: 'Road warden camp' },
        mechanics: { core: { focus: 'awareness' } }
      },
      derivedCache: {}
    });

    resourceRepo.upsert({
      characterId: 'pc_1',
      resourceId: 'stamina',
      currentValue: 2,
      maxValue: 6,
      visibility: 'public'
    });

    effectRepo.create({
      id: 'fx_1',
      characterId: 'pc_1',
      effectId: 'lingering_silence',
      status: 'active',
      visibility: 'gm_hidden',
      durationJson: JSON.stringify({ kind: 'indefinite' }),
      stateJson: JSON.stringify({ source: 'mist' }),
      appliedAt: '2026-04-19T10:00:00.000Z'
    });

    const service = createRecoveryService({
      recoveries: [
        {
          id: 'breather',
          requirements: {
            minimumElapsed: {
              unit: 'minute',
              amount: 10
            },
            interruptionsInvalidate: true
          },
          resourceChanges: [
            {
              resourceId: 'stamina',
              mode: 'restore_to_max'
            }
          ],
          effectChanges: [
            {
              effectId: 'lingering_silence',
              mode: 'remove_active'
            }
          ]
        }
      ],
      resourceDefinitions: [
        {
          id: 'stamina'
        }
      ],
      effectDefinitions: [
        {
          id: 'lingering_silence'
        }
      ],
      resourceService: createResourceStateService({
        resourceRepo,
        resources: [
          {
            id: 'stamina',
            visibility: 'public',
            initialValue: { kind: 'fixed', value: 6 },
            maxValue: { kind: 'fixed', value: 6 }
          }
        ]
      }),
      effectService: {
        listEffects(subject) {
          if (subject.kind !== 'character') {
            return [];
          }

          return effectRepo.listActiveByCharacter(subject.id);
        },
        listCharacterEffects(characterId: string) {
          return effectRepo.listActiveByCharacter(characterId);
        },
        removeEffect() {
          throw new Error('remove effect failed');
        }
      },
      transaction: createTransactionRunner(db)
    });

    expect(() =>
      service.applyRecovery({
        characterId: 'pc_1',
        recoveryId: 'breather',
        context: {
          elapsed: {
            unit: 'minute',
            amount: 10
          },
          interrupted: false
        },
        reasonCode: 'downtime'
      })
    ).toThrow(/remove effect failed/);

    expect(resourceRepo.get('pc_1', 'stamina')).toMatchObject({
      currentValue: 2,
      maxValue: 6
    });
    expect(effectRepo.get('fx_1')).toMatchObject({
      status: 'active'
    });
  });
});
