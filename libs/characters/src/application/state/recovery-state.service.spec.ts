import { describe, expect, it, vi } from 'vitest';
import {
  drizzleDatabaseOn,
  PassThroughTransactionRunner,
  seedCampaign,
  transactionRunnerOn
} from '@storywarden/core/testing';
import { DrizzleCharacterRepository } from '../../infrastructure/persistence/drizzle-character.repository';
import { DrizzleRuntimeSubjectEffectRepository } from '../../infrastructure/persistence/drizzle-runtime-subject-effect.repository';
import { DrizzleRuntimeSubjectResourceRepository } from '../../infrastructure/persistence/drizzle-runtime-subject-resource.repository';
import { createDatabase, runMigrations } from '@storywarden/core/database';
import { EffectStateService } from './effect-state.service';
import { RecoveryStateService } from './recovery-state.service';
import { ResourceStateService } from './resource-state.service';
import type { CharactersSystemSource } from '../ports/characters-system-source.port';
import type { EffectDefinition, ResourceDefinition } from '../../domain/character-state.types';
import { charactersCampaign } from '../../testing/characters-contexts';
import { charactersSystem, StaticCharactersSystemSource } from '../../testing/characters-systems';

const pc1 = { kind: 'character' as const, id: 'pc_1' };

/** The campaign the calls name; the service reads only its pin, `example-fantasy@0.2.0`. */
const campaign = charactersCampaign('campaign-1');

const stamina: ResourceDefinition = {
  id: 'stamina',
  visibility: 'public',
  initialValue: { kind: 'fixed', value: 6 },
  maxValue: { kind: 'fixed', value: 6 }
};

const lingeringSilence: EffectDefinition = {
  id: 'lingering_silence',
  visibility: 'gm_hidden',
  exclusiveBehavior: 'reject',
  duration: { kind: 'indefinite' }
};

/** The recovery service of the module `systems` serves, on a database without any state. */
function recoveryServiceOn(systems: CharactersSystemSource) {
  const db = createDatabase(':memory:');
  runMigrations(db);
  const drizzle = drizzleDatabaseOn(db);

  return new RecoveryStateService(
    systems,
    new ResourceStateService(new DrizzleRuntimeSubjectResourceRepository(drizzle), systems),
    new EffectStateService(new DrizzleRuntimeSubjectEffectRepository(drizzle), systems),
    new PassThroughTransactionRunner()
  );
}

function seedService() {
  const db = createDatabase(':memory:');
  runMigrations(db);

  const drizzle = drizzleDatabaseOn(db);
  const characters = new DrizzleCharacterRepository(drizzle);
  const resourceRepo = new DrizzleRuntimeSubjectResourceRepository(drizzle);
  const effectRepo = new DrizzleRuntimeSubjectEffectRepository(drizzle);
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
      identity: { name: 'Nim', archetype: 'Scout' },
      narrative: { origin: 'Road warden camp' },
      mechanics: { core: { focus: 'awareness' } }
    },
    derivedCache: {}
  });

  resourceRepo.upsert({
    subject: pc1,
    resourceId: 'stamina',
    currentValue: 2,
    maxValue: 6,
    visibility: 'public'
  });

  resourceRepo.upsert({
    subject: pc1,
    resourceId: 'focus',
    currentValue: 1,
    maxValue: 3,
    visibility: 'owner_audit'
  });

  resourceRepo.upsert({
    subject: pc1,
    resourceId: 'resolve',
    currentValue: 4,
    maxValue: 5,
    visibility: 'public'
  });

  effectRepo.create({
    id: 'fx_1',
    subject: pc1,
    effectId: 'lingering_silence',
    status: 'active',
    visibility: 'gm_hidden',
    durationJson: JSON.stringify({ kind: 'indefinite' }),
    stateJson: JSON.stringify({ source: 'mist' }),
    appliedAt: '2026-04-19T10:00:00.000Z'
  });

  effectRepo.create({
    id: 'fx_2',
    subject: pc1,
    effectId: 'lingering_silence',
    status: 'active',
    visibility: 'gm_hidden',
    durationJson: JSON.stringify({ kind: 'indefinite' }),
    stateJson: JSON.stringify({ source: 'echo' }),
    appliedAt: '2026-04-19T10:01:00.000Z'
  });

  effectRepo.create({
    id: 'fx_3',
    subject: pc1,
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

  const systems = new StaticCharactersSystemSource(
    charactersSystem({
      resources: {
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
        ],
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
        ]
      },
      effects: {
        effects: [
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
      }
    })
  );
  const service = new RecoveryStateService(
    systems,
    new ResourceStateService(resourceRepo, systems),
    new EffectStateService(effectRepo, systems),
    transactionRunnerOn(db)
  );

  return {
    service,
    resourceRepo,
    effectRepo
  };
}

describe('RecoveryStateService', () => {
  it('applies a valid recovery and removes matching active effects', () => {
    const { service, resourceRepo, effectRepo } = seedService();

    const result = service.applyRecovery(campaign, {
      subject: pc1,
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

    expect(resourceRepo.get(pc1, 'stamina')).toMatchObject({
      currentValue: 6,
      maxValue: 6
    });
    expect(resourceRepo.get(pc1, 'focus')).toMatchObject({
      currentValue: 3,
      maxValue: 3
    });
    expect(resourceRepo.get(pc1, 'resolve')).toMatchObject({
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
    const systems = new StaticCharactersSystemSource(
      charactersSystem({
        resources: {
          resources: [stamina],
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
          ]
        },
        effects: { effects: [lingeringSilence] }
      })
    );
    const service = recoveryServiceOn(systems);

    expect(() =>
      service.applyRecovery(campaign, {
        subject: pc1,
        recoveryId: 'breather',
        context: { elapsed: { unit: 'minute', amount: 10 }, interrupted: false },
        reasonCode: 'downtime'
      })
    ).toThrow(/Unknown resource definition: missing_resource/);
  });

  it('rejects recovery definitions that reference unknown module effects', () => {
    const systems = new StaticCharactersSystemSource(
      charactersSystem({
        resources: {
          resources: [stamina],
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
          ]
        },
        effects: { effects: [lingeringSilence] }
      })
    );
    const service = recoveryServiceOn(systems);

    expect(() =>
      service.applyRecovery(campaign, {
        subject: pc1,
        recoveryId: 'breather',
        context: { elapsed: { unit: 'minute', amount: 10 }, interrupted: false },
        reasonCode: 'downtime'
      })
    ).toThrow(/Unknown effect definition: missing_effect/);
  });

  it('rejects unknown recovery definitions', () => {
    const { service } = seedService();

    expect(() =>
      service.applyRecovery(campaign, {
        subject: pc1,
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
      service.applyRecovery(campaign, {
        subject: pc1,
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
      service.applyRecovery(campaign, {
        subject: pc1,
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
      service.applyRecovery(campaign, {
        subject: pc1,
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
      service.applyRecovery(campaign, {
        subject: pc1,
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

    expect(resourceRepo.get(pc1, 'stamina')).toMatchObject({
      currentValue: 2,
      maxValue: 6
    });
    expect(resourceRepo.get(pc1, 'focus')).toMatchObject({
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

    const drizzle = drizzleDatabaseOn(db);
    const characters = new DrizzleCharacterRepository(drizzle);
    const resourceRepo = new DrizzleRuntimeSubjectResourceRepository(drizzle);
    const effectRepo = new DrizzleRuntimeSubjectEffectRepository(drizzle);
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
        identity: { name: 'Nim', archetype: 'Scout' },
        narrative: { origin: 'Road warden camp' },
        mechanics: { core: { focus: 'awareness' } }
      },
      derivedCache: {}
    });

    resourceRepo.upsert({
      subject: pc1,
      resourceId: 'stamina',
      currentValue: 2,
      maxValue: 6,
      visibility: 'public'
    });

    effectRepo.create({
      id: 'fx_1',
      subject: pc1,
      effectId: 'lingering_silence',
      status: 'active',
      visibility: 'gm_hidden',
      durationJson: JSON.stringify({ kind: 'indefinite' }),
      stateJson: JSON.stringify({ source: 'mist' }),
      appliedAt: '2026-04-19T10:00:00.000Z'
    });

    const systems = new StaticCharactersSystemSource(
      charactersSystem({
        resources: {
          resources: [
            {
              id: 'stamina',
              visibility: 'public',
              initialValue: { kind: 'fixed', value: 6 },
              maxValue: { kind: 'fixed', value: 6 }
            }
          ],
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
          ]
        },
        effects: { effects: [lingeringSilence] }
      })
    );
    const effectService = new EffectStateService(effectRepo, systems);

    vi.spyOn(effectService, 'removeEffect').mockImplementation(() => {
      throw new Error('remove effect failed');
    });

    const service = new RecoveryStateService(
      systems,
      new ResourceStateService(resourceRepo, systems),
      effectService,
      transactionRunnerOn(db)
    );

    expect(() =>
      service.applyRecovery(campaign, {
        subject: pc1,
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

    expect(resourceRepo.get(pc1, 'stamina')).toMatchObject({
      currentValue: 2,
      maxValue: 6
    });
    expect(effectRepo.get('fx_1')).toMatchObject({
      status: 'active'
    });
  });
});
