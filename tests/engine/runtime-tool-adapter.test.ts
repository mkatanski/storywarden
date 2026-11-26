import { describe, it, vi } from 'vitest';
import { expect } from '../support/expect.js';
import { createEffectStateService } from '../../src/character-state/effect-state-service.js';
import { createRecoveryService } from '../../src/character-state/recovery-service.js';
import { createResourceStateService } from '../../src/character-state/resource-state-service.js';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository.js';
import { createCharacterRepository } from '../../src/db/repositories/character-repository.js';
import { createOwnedItemRepository } from '../../src/db/repositories/owned-item-repository.js';
import { createPreparedPowerRepository } from '../../src/db/repositories/prepared-power-repository.js';
import { createRuntimeSubjectEffectRepository } from '../../src/db/repositories/runtime-subject-effect-repository.js';
import { createRuntimeSubjectResourceRepository } from '../../src/db/repositories/runtime-subject-resource-repository.js';
import { createSessionRepository } from '../../src/db/repositories/session-repository.js';
import { createRuntimeToolAdapter } from '../../src/engine/runtime-tool-adapter.js';
import { aggregateRuntimeEventVisibility } from '../../src/tools/support/runtime-events.js';
import { createEventLog } from '../../src/memory/event-log.js';
import { createOwnedRuntimeCollectionsService } from '../../src/owned-runtime-collections/service.js';

function createTransactionRunner(db: Pick<ReturnType<typeof createDatabase>, 'transaction'>) {
  return <T>(work: () => T) => db.transaction(work)();
}

function seedRuntimeAdapter(options?: {
  eventLog?: Pick<ReturnType<typeof createEventLog>, 'append'>;
  entityInstantiation?: {
    instantiate: (input: {
      encounterId: string;
      blueprintRef: { kind: string; id: string };
      displayNameOverride?: string;
      sideKey?: string;
    }) => {
      entity: {
        id: string;
        encounterId: string;
        blueprintRef: { kind: string; id: string };
        displayName: string;
        summary: string[];
        sideKey?: string;
        moduleState: Record<string, unknown>;
        status: 'active' | 'removed';
        createdAt: string;
        updatedAt: string;
      };
    };
    remove: (input: { entityId: string; reasonCode: string }) => {
      entityId: string;
      removedCombatantIds: string[];
    };
  };
  ownedRuntimeCollections?: Parameters<
    typeof createRuntimeToolAdapter
  >[0]['ownedRuntimeCollections'];
  refreshCharacterProjection?: Parameters<
    typeof createRuntimeToolAdapter
  >[0]['refreshCharacterProjection'];
}) {
  const db = createDatabase(':memory:');
  runMigrations(db);

  const campaigns = createCampaignRepository(db);
  const characters = createCharacterRepository(db);
  const resourceRepo = createRuntimeSubjectResourceRepository(db);
  const effectRepo = createRuntimeSubjectEffectRepository(db);
  const sessions = createSessionRepository(db);
  const campaignId = campaigns.create({
    name: 'Ashfall',
    playMode: 'solo'
  });
  const otherCampaignId = campaigns.create({
    name: 'Blackglass',
    playMode: 'solo'
  });
  const sessionId = sessions.ensure({
    id: 'session_1',
    campaignId,
    title: 'Runtime Session'
  });

  characters.upsert({
    id: 'pc_1',
    campaignId,
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    kind: 'player',
    sheetVersion: 1,
    moduleSheet: {
      identity: { name: 'Nim' }
    },
    derivedCache: {}
  });
  characters.upsert({
    id: 'pc_2',
    campaignId: otherCampaignId,
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    kind: 'player',
    sheetVersion: 1,
    moduleSheet: {
      identity: { name: 'Vey' }
    },
    derivedCache: {}
  });

  resourceRepo.upsert({
    subject: { kind: 'character', id: 'pc_1' },
    resourceId: 'stamina',
    currentValue: 2,
    maxValue: 6,
    visibility: 'public'
  });

  effectRepo.create({
    id: 'fx_public',
    subject: { kind: 'character', id: 'pc_1' },
    effectId: 'brief_haste',
    status: 'active',
    visibility: 'public',
    durationJson: JSON.stringify({
      kind: 'elapsed_time',
      unit: 'minute',
      remaining: 2
    }),
    stateJson: JSON.stringify({}),
    appliedAt: '2026-04-19T10:00:00.000Z'
  });
  effectRepo.create({
    id: 'fx_hidden',
    subject: { kind: 'character', id: 'pc_1' },
    effectId: 'shadow_clock',
    status: 'active',
    visibility: 'gm_hidden',
    durationJson: JSON.stringify({
      kind: 'step_count',
      counter: 'round',
      remaining: 2
    }),
    stateJson: JSON.stringify({}),
    appliedAt: '2026-04-19T10:01:00.000Z'
  });
  effectRepo.create({
    id: 'fx_recovery',
    subject: { kind: 'character', id: 'pc_1' },
    effectId: 'lingering_silence',
    status: 'active',
    visibility: 'gm_hidden',
    durationJson: JSON.stringify({
      kind: 'indefinite'
    }),
    stateJson: JSON.stringify({}),
    appliedAt: '2026-04-19T10:02:00.000Z'
  });
  effectRepo.create({
    id: 'fx_other_campaign',
    subject: { kind: 'character', id: 'pc_2' },
    effectId: 'shadow_clock',
    status: 'active',
    visibility: 'gm_hidden',
    durationJson: JSON.stringify({
      kind: 'step_count',
      counter: 'round',
      remaining: 2
    }),
    stateJson: JSON.stringify({}),
    appliedAt: '2026-04-19T10:03:00.000Z'
  });

  const transaction = createTransactionRunner(db);
  const resourceStateService = createResourceStateService({
    resourceRepo,
    resources: [
      {
        id: 'stamina',
        visibility: 'public',
        initialValue: { kind: 'fixed', value: 2 },
        maxValue: { kind: 'fixed', value: 6 }
      }
    ]
  });
  const effectStateService = createEffectStateService({
    effectRepo,
    effectDefinitions: [
      {
        id: 'brief_haste',
        visibility: 'public',
        exclusiveBehavior: 'reject',
        duration: {
          kind: 'elapsed_time',
          unit: 'minute',
          amount: 2
        }
      },
      {
        id: 'shadow_clock',
        visibility: 'gm_hidden',
        exclusiveSlotKey: 'stance',
        exclusiveBehavior: 'supersede',
        duration: {
          kind: 'step_count',
          counter: 'round',
          amount: 2
        }
      },
      {
        id: 'silver_guard',
        visibility: 'public',
        exclusiveSlotKey: 'stance',
        exclusiveBehavior: 'supersede',
        duration: {
          kind: 'step_count',
          counter: 'round',
          amount: 2
        }
      },
      {
        id: 'veil_guard',
        visibility: 'gm_hidden',
        exclusiveSlotKey: 'stance',
        exclusiveBehavior: 'supersede',
        duration: {
          kind: 'step_count',
          counter: 'round',
          amount: 2
        }
      },
      {
        id: 'lingering_silence',
        visibility: 'gm_hidden',
        exclusiveBehavior: 'reject',
        duration: {
          kind: 'indefinite'
        }
      }
    ]
  });
  const recoveryService = createRecoveryService({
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
            mode: 'restore_by_amount',
            amount: 2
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
        id: 'brief_haste'
      },
      {
        id: 'shadow_clock'
      },
      {
        id: 'lingering_silence'
      }
    ],
    resourceService: resourceStateService,
    effectService: effectStateService,
    transaction
  });
  const persistedEventLog = createEventLog(db);
  const eventLog = options?.eventLog ?? persistedEventLog;
  const ownedRuntimeCollections =
    options?.ownedRuntimeCollections ??
    createOwnedRuntimeCollectionsService({
      ownedItems: createOwnedItemRepository(db),
      preparedPowers: createPreparedPowerRepository(db),
      listGrantedPowerRefs: () => []
    });
  const adapter = createRuntimeToolAdapter({
    campaignId,
    effectRepo,
    effectStateService,
    entityInstantiation: options?.entityInstantiation,
    eventLog,
    refreshCharacterProjection: options?.refreshCharacterProjection,
    resourceRepo,
    resourceStateService,
    recoveryService,
    sessionId,
    systemModuleId: 'example-fantasy',
    systemModuleVersion: '0.2.0',
    characters,
    ownedRuntimeCollections,
    transaction
  });

  return {
    adapter,
    eventLog: persistedEventLog,
    effectRepo,
    resourceRepo,
    sessionId
  };
}

describe('aggregateRuntimeEventVisibility', () => {
  it('uses explicit most-restrictive precedence rather than input order', () => {
    expect(aggregateRuntimeEventVisibility(['reveal_later', 'gm_hidden', 'owner_audit'])).toBe(
      'gm_hidden'
    );
    expect(aggregateRuntimeEventVisibility(['owner_audit', 'reveal_later', 'gm_hidden'])).toBe(
      'gm_hidden'
    );
    expect(aggregateRuntimeEventVisibility(['public', 'reveal_later', 'owner_audit'])).toBe(
      'owner_audit'
    );
    expect(aggregateRuntimeEventVisibility([])).toBe('public');
  });
});

describe('createRuntimeToolAdapter', () => {
  it('keeps reconciliation events restrictive when the payload includes prior hidden visibility', () => {
    const { adapter, eventLog, sessionId } = seedRuntimeAdapter();

    adapter.appendCharacterStateReconciledEvent({
      characterId: 'pc_1',
      reconciliation: {
        trigger: 'startup',
        initializedResources: [],
        clampedResources: [],
        maxValueChangedResources: [],
        visibilityChangedResources: [
          {
            resourceId: 'stamina',
            fromVisibility: 'gm_hidden',
            toVisibility: 'public'
          }
        ]
      }
    });

    expect(eventLog.listRecent(sessionId, 1)).toEqual([
      expect.objectContaining({
        kind: 'character_state_reconciled',
        visibility: 'gm_hidden',
        payload: expect.objectContaining({
          visibilityChangedResources: [
            {
              resourceId: 'stamina',
              fromVisibility: 'gm_hidden',
              toVisibility: 'public'
            }
          ]
        })
      })
    ]);
  });

  it('rejects duration updates that reference effect state outside the active campaign scope', async () => {
    const { adapter, effectRepo, eventLog, sessionId } = seedRuntimeAdapter();

    await expect(
      adapter.handlers.expireEffects({
        effectStateIds: ['fx_public'],
        durationUpdates: [
          {
            effectStateId: 'fx_other_campaign',
            duration: {
              kind: 'step_count',
              counter: 'round',
              remaining: 1
            }
          }
        ],
        reasonCode: 'expire'
      })
    ).rejects.toThrow(/Character not found: pc_2/);

    expect(effectRepo.get('fx_other_campaign')).toMatchObject({
      status: 'active',
      durationJson: JSON.stringify({
        kind: 'step_count',
        counter: 'round',
        remaining: 2
      })
    });
    expect(eventLog.listRecent(sessionId)).toEqual([]);
  });

  it('uses the most restrictive visibility across expired and duration-updated effects', async () => {
    const { adapter, eventLog, sessionId } = seedRuntimeAdapter();

    await adapter.handlers.expireEffects({
      effectStateIds: ['fx_public'],
      durationUpdates: [
        {
          effectStateId: 'fx_hidden',
          duration: {
            kind: 'step_count',
            counter: 'round',
            remaining: 1
          }
        }
      ],
      reasonCode: 'expire'
    });

    expect(eventLog.listRecent(sessionId, 1)).toEqual([
      expect.objectContaining({
        kind: 'effects_expired',
        visibility: 'gm_hidden'
      })
    ]);
  });

  it('uses the most restrictive visibility across both sides of a supersession pair', async () => {
    const { adapter, eventLog, sessionId } = seedRuntimeAdapter();

    const first = await adapter.handlers.applyEffect({
      characterId: 'pc_1',
      effectId: 'silver_guard',
      reasonCode: 'apply_visible'
    });

    const second = await adapter.handlers.applyEffect({
      characterId: 'pc_1',
      effectId: 'veil_guard',
      reasonCode: 'apply_hidden'
    });

    const supersessionEvents = eventLog
      .listRecent(sessionId, 4)
      .filter((event) => event.kind === 'effect_state_changed')
      .filter((event) => {
        const payload = event.payload as { effectStateId?: string };
        return (
          payload.effectStateId === first.effectStateId ||
          payload.effectStateId === second.effectStateId
        );
      });

    expect(supersessionEvents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          visibility: 'gm_hidden',
          payload: expect.objectContaining({
            effectStateId: first.effectStateId,
            changeKind: 'superseded',
            replacedByEffectStateId: second.effectStateId
          })
        }),
        expect.objectContaining({
          visibility: 'gm_hidden',
          payload: expect.objectContaining({
            effectStateId: second.effectStateId,
            changeKind: 'applied',
            supersededEffectStateId: first.effectStateId
          })
        })
      ])
    );
  });

  it('persists a deduped expired effects audit payload when duplicate ids are submitted', async () => {
    const { adapter, eventLog, sessionId } = seedRuntimeAdapter();

    await adapter.handlers.expireEffects({
      effectStateIds: ['fx_public', 'fx_public'],
      durationUpdates: [],
      reasonCode: 'expire'
    });

    expect(eventLog.listRecent(sessionId, 1)).toEqual([
      expect.objectContaining({
        kind: 'effects_expired',
        visibility: 'public',
        payload: {
          expiredEffectIds: ['fx_public'],
          durationUpdates: [],
          reasonCode: 'expire',
          effects: [
            {
              effectStateId: 'fx_public',
              characterId: 'pc_1',
              effectId: 'brief_haste',
              beforeStatus: 'active',
              afterStatus: 'expired'
            }
          ]
        }
      })
    ]);
  });

  it('omits exclusiveSlotKey for effects without an exclusive slot', async () => {
    const { adapter } = seedRuntimeAdapter();

    const runtimeState = await adapter.handlers.getCharacterRuntimeState({
      characterId: 'pc_1'
    });
    const slotlessEffect = runtimeState.effects.find((effect) => effect.id === 'fx_public');

    expect(slotlessEffect).toBeDefined();
    expect(slotlessEffect?.exclusiveSlotKey).toBeUndefined();
  });

  it('supports subject-aware resource mutations for encounter entities without forcing character ids into audit payloads', async () => {
    const { adapter, eventLog, resourceRepo, sessionId } = seedRuntimeAdapter();
    const subject = { kind: 'encounter_entity', id: 'wolf_1' } as const;

    resourceRepo.upsert({
      subject,
      resourceId: 'stamina',
      currentValue: 3,
      maxValue: 6,
      visibility: 'public'
    });

    await expect(
      adapter.handlers.spendSubjectResource({
        subject,
        resourceId: 'stamina',
        amount: 1,
        reasonCode: 'bite'
      })
    ).resolves.toEqual(
      expect.objectContaining({
        subject,
        resourceId: 'stamina',
        after: {
          currentValue: 2,
          maxValue: 6
        }
      })
    );

    const [event] = eventLog.listRecent(sessionId, 1);

    expect(event).toEqual(
      expect.objectContaining({
        kind: 'resource_state_changed',
        payload: expect.objectContaining({
          subject,
          resourceId: 'stamina',
          changeKind: 'spent',
          reasonCode: 'bite'
        })
      })
    );
    expect((event.payload as { characterId?: string }).characterId).toBeUndefined();
  });

  it('refreshes mechanics-facing character projections after owned collection mutations', async () => {
    const refreshCharacterProjection = vi.fn(() => ({
      trigger: 'runtime_collection_mutated' as const,
      initializedResources: ['stamina'],
      clampedResources: [],
      maxValueChangedResources: [],
      visibilityChangedResources: []
    }));
    const { adapter, eventLog, sessionId } = seedRuntimeAdapter({
      refreshCharacterProjection
    });
    if (!adapter.handlers.grantOwnedItem || !adapter.handlers.setOwnedItemLocation) {
      throw new Error('Expected owned item handlers to be defined');
    }

    const item = await adapter.handlers.grantOwnedItem({
      owner: { kind: 'character', id: 'pc_1' },
      itemRef: { kind: 'item', id: 'chain_mail' },
      quantity: 1
    });

    await adapter.handlers.setOwnedItemLocation({
      itemInstanceId: item.id,
      location: 'equipped',
      assignmentKey: 'armor'
    });

    expect(refreshCharacterProjection).toHaveBeenCalledWith({
      characterId: 'pc_1',
      reason: 'owned_item_location_changed'
    });
    expect(eventLog.listRecent(sessionId, 3)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'character_state_reconciled',
          payload: expect.objectContaining({
            characterId: 'pc_1',
            trigger: 'runtime_collection_mutated',
            initializedResources: ['stamina']
          })
        })
      ])
    );
  });

  it('records encounter entity instantiation and removal through the runtime event log', async () => {
    const instantiate = vi.fn(
      (input: {
        encounterId: string;
        blueprintRef: { kind: string; id: string };
        displayNameOverride?: string;
        sideKey?: string;
      }) => ({
        entity: {
          id: 'wolf_1',
          encounterId: input.encounterId,
          blueprintRef: input.blueprintRef,
          displayName: input.displayNameOverride ?? 'Wolf',
          summary: ['Beast', 'Fast hunter'],
          ...(input.sideKey ? { sideKey: input.sideKey } : {}),
          moduleState: {},
          status: 'active' as const,
          createdAt: '2026-04-22T10:00:00.000Z',
          updatedAt: '2026-04-22T10:00:00.000Z'
        }
      })
    );
    const remove = vi.fn(() => ({
      entityId: 'wolf_1',
      removedCombatantIds: ['wolf_1']
    }));
    const { adapter, eventLog, sessionId } = seedRuntimeAdapter({
      entityInstantiation: {
        instantiate,
        remove
      }
    });
    expect(typeof adapter.handlers.instantiateEncounterEntity).toBe('function');
    expect(typeof adapter.handlers.removeEncounterEntity).toBe('function');
    if (!adapter.handlers.instantiateEncounterEntity || !adapter.handlers.removeEncounterEntity) {
      throw new Error('Expected encounter entity handlers to be defined');
    }

    await expect(
      adapter.handlers.instantiateEncounterEntity({
        encounterId: 'enc_1',
        blueprintRef: { kind: 'creature', id: 'wolf' },
        displayNameOverride: 'Hungry Wolf',
        sideKey: 'foes'
      })
    ).resolves.toEqual({
      id: 'wolf_1',
      encounterId: 'enc_1',
      blueprintRef: { kind: 'creature', id: 'wolf' },
      displayName: 'Hungry Wolf',
      summary: ['Beast', 'Fast hunter'],
      sideKey: 'foes',
      moduleState: {},
      status: 'active',
      createdAt: '2026-04-22T10:00:00.000Z',
      updatedAt: '2026-04-22T10:00:00.000Z'
    });

    await expect(
      adapter.handlers.removeEncounterEntity({
        entityId: 'wolf_1',
        reasonCode: 'fled'
      })
    ).resolves.toEqual({
      entityId: 'wolf_1',
      removedCombatantIds: ['wolf_1']
    });

    expect(instantiate).toHaveBeenCalledWith({
      encounterId: 'enc_1',
      blueprintRef: { kind: 'creature', id: 'wolf' },
      displayNameOverride: 'Hungry Wolf',
      sideKey: 'foes'
    });
    expect(remove).toHaveBeenCalledWith({
      entityId: 'wolf_1',
      reasonCode: 'fled'
    });
    expect(eventLog.listRecent(sessionId, 2)).toEqual([
      expect.objectContaining({
        kind: 'encounter_entity_removed',
        payload: expect.objectContaining({
          entityId: 'wolf_1',
          removedCombatantIds: ['wolf_1'],
          reasonCode: 'fled'
        })
      }),
      expect.objectContaining({
        kind: 'encounter_entity_instantiated',
        payload: expect.objectContaining({
          entityId: 'wolf_1',
          encounterId: 'enc_1',
          blueprintRef: { kind: 'creature', id: 'wolf' },
          displayName: 'Hungry Wolf',
          sideKey: 'foes'
        })
      })
    ]);
  });

  it('rolls back recovery mutations when a later event-log append fails', async () => {
    let appendCount = 0;
    const eventLog = {
      append() {
        appendCount += 1;

        if (appendCount === 2) {
          throw new Error('event log unavailable');
        }

        return appendCount;
      }
    };
    const { adapter, effectRepo, resourceRepo } = seedRuntimeAdapter({ eventLog });

    await expect(
      adapter.handlers.applyRecovery({
        characterId: 'pc_1',
        recoveryId: 'breather',
        context: {
          elapsed: {
            unit: 'minute',
            amount: 10
          },
          interrupted: false
        },
        reasonCode: 'recover'
      })
    ).rejects.toThrow(/event log unavailable/);

    expect(resourceRepo.get({ kind: 'character', id: 'pc_1' }, 'stamina')).toMatchObject({
      currentValue: 2,
      maxValue: 6
    });
    expect(effectRepo.get('fx_recovery')).toMatchObject({
      status: 'active',
      endedAt: null
    });
  });
});
