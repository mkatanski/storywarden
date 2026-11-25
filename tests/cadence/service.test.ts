import { describe, it, vi } from 'vitest';
import { expect } from '../support/expect.js';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository.js';
import { createSessionRepository } from '../../src/db/repositories/session-repository.js';
import { createTurnRepository } from '../../src/db/repositories/turn-repository.js';
import { createEventLog } from '../../src/memory/event-log.js';
import { createProgressionRepository } from '../../src/db/repositories/progression-repository.js';
import { createCadenceStateRepository } from '../../src/db/repositories/cadence-state-repository.js';
import { createCadenceService } from '../../src/cadence/service.js';
import type { CadenceDefinitionsDocument, CadenceSnapshot } from '../../src/cadence/types.js';

type CadenceStateStub = Omit<
  ReturnType<typeof createCadenceStateRepository>,
  'listElapsedBySession' | 'listCountersBySession' | 'getActiveTravelState' | 'getActiveRestState'
> & {
  listElapsedBySession(sessionId: string): CadenceSnapshot['elapsed'];
  listCountersBySession(sessionId: string): CadenceSnapshot['counters'];
  getActiveTravelState(sessionId: string): {
    travelStateId: string;
    sessionId: string;
    paceId: string;
    status: 'active' | 'ended';
    metadataJson: string;
  } | null;
  getActiveRestState(sessionId: string): {
    restStateId: string;
    sessionId: string;
    restKindId: string;
    status: 'in_progress' | 'completed' | 'interrupted';
    metadataJson: string;
  } | null;
};

function createCadenceDefinitions(
  overrides: Partial<CadenceDefinitionsDocument> = {}
): CadenceDefinitionsDocument {
  return {
    initiative: {
      mode: 'manual',
      ties: 'stable'
    },
    counters: [{ id: 'round' }],
    actionSlots: [
      { id: 'main', refreshOn: ['turn_started'] },
      { id: 'response', refreshOn: ['round_advanced'] }
    ],
    travelPaces: [{ id: 'steady' }, { id: 'cautious' }],
    restKinds: [{ id: 'breather', completionRecoveries: ['breather'] }],
    ...overrides
  };
}

function createProjectorStub(input: {
  cadenceState: CadenceStateStub;
  cadenceDefinitions: CadenceDefinitionsDocument;
}) {
  const cadenceDefinitions = input.cadenceDefinitions;

  return {
    applyRecords(sessionId: string, records: Array<Record<string, unknown> & { kind: string }>) {
      const session = input.cadenceState.getSession(sessionId) ?? {
        sessionId,
        activeEncounterId: null,
        activeTravelStateId: null,
        activeRestStateId: null,
        lastProgressionSequence: 0
      };

      input.cadenceState.upsertSession(session);

      for (const record of records) {
        const kind = record.kind;

        if (kind === 'combat_started') {
          input.cadenceState.upsertEncounter({
            encounterId: String(record.scopeId),
            sessionId,
            status: 'active',
            activeCombatantId: null,
            activeTurnNumber: 0,
            initiativeOrderVersion: null
          });
          input.cadenceState.upsertSession({
            ...session,
            activeEncounterId: String(record.scopeId),
            lastProgressionSequence: Number(record.sequence)
          });
          continue;
        }

        if (kind === 'combat_ended') {
          const encounter = input.cadenceState.getEncounter(String(record.scopeId));
          if (encounter) {
            input.cadenceState.upsertEncounter({
              ...encounter,
              status: 'ended',
              activeCombatantId: null
            });
          }
          input.cadenceState.upsertSession({
            ...session,
            activeEncounterId: null,
            lastProgressionSequence: Number(record.sequence)
          });
          continue;
        }

        if (kind === 'combatant_added') {
          const payload = record.payload as {
            combatantId: string;
            displayName: string;
            subject: { kind: 'character' | 'encounter_entity'; id: string };
            sideKey?: string;
          };
          const existing = input.cadenceState.listEncounterCombatants(String(record.scopeId));
          input.cadenceState.replaceCombatants(String(record.scopeId), [
            ...existing.filter((combatant) => combatant.combatantId !== payload.combatantId),
            {
              combatantId: payload.combatantId,
              subject: payload.subject,
              characterId: payload.subject.kind === 'character' ? payload.subject.id : null,
              displayName: payload.displayName,
              sideKey: payload.sideKey ?? null,
              participationStatus: 'active',
              initiativeRank: null,
              initiativeScore: null,
              tieBreaker: null
            }
          ]);
          continue;
        }

        if (kind === 'combatant_removed') {
          const removedCombatantId = String(
            (record.payload as { combatantId: string }).combatantId
          );
          const encounter = input.cadenceState.getEncounter(String(record.scopeId));
          if (encounter?.activeCombatantId === removedCombatantId) {
            input.cadenceState.upsertEncounter({
              ...encounter,
              activeCombatantId: null,
              activeTurnNumber: 0
            });
          }
          const combatants = input.cadenceState
            .listEncounterCombatants(String(record.scopeId))
            .map((combatant) =>
              combatant.combatantId === removedCombatantId
                ? { ...combatant, participationStatus: 'removed' as const }
                : combatant
            );
          input.cadenceState.replaceCombatants(String(record.scopeId), combatants);
          input.cadenceState.replaceCombatantSlots(String(record.scopeId), removedCombatantId, []);
          continue;
        }

        if (kind === 'initiative_order_set') {
          const order = (
            record.payload as {
              order: Array<{
                combatantId: string;
                rank: number;
                score?: number;
                tieBreaker?: number;
              }>;
            }
          ).order;
          const combatants = input.cadenceState
            .listEncounterCombatants(String(record.scopeId))
            .map((combatant) => {
              const entry = order.find((item) => item.combatantId === combatant.combatantId);

              return {
                ...combatant,
                initiativeRank: entry?.rank ?? null,
                initiativeScore: entry?.score ?? null,
                tieBreaker: entry?.tieBreaker ?? null
              };
            });
          input.cadenceState.replaceCombatants(String(record.scopeId), combatants);
          continue;
        }

        if (kind === 'round_advanced') {
          const payload = record.payload as { counterKey: string; amount: number };
          const current = input.cadenceState.getCounter({
            scopeType: 'encounter',
            scopeId: String(record.scopeId),
            counterKey: payload.counterKey
          });
          input.cadenceState.setCounter({
            scopeType: 'encounter',
            scopeId: String(record.scopeId),
            counterKey: payload.counterKey,
            value: (current?.value ?? 0) + payload.amount
          });
          continue;
        }

        if (kind === 'turn_started') {
          const payload = record.payload as { combatantId: string; turnNumber: number };
          const encounter = input.cadenceState.getEncounter(String(record.scopeId));
          if (encounter) {
            input.cadenceState.upsertEncounter({
              ...encounter,
              activeCombatantId: payload.combatantId,
              activeTurnNumber: payload.turnNumber
            });
          }
          continue;
        }

        if (kind === 'action_slot_opened' || kind === 'action_slot_consumed') {
          const payload = record.payload as {
            encounterId: string;
            combatantId: string;
            slotKey: string;
          };
          const existing = input.cadenceState.listCombatantSlots(
            payload.encounterId,
            payload.combatantId
          );
          const state = kind === 'action_slot_opened' ? 'open' : 'consumed';
          input.cadenceState.replaceCombatantSlots(payload.encounterId, payload.combatantId, [
            ...existing.filter((slot) => slot.slotKey !== payload.slotKey),
            { slotKey: payload.slotKey, state }
          ]);
          continue;
        }

        if (kind === 'time_advanced') {
          const payload = record.payload as { unit: string; amount: number };
          input.cadenceState.addElapsed({
            scopeType: 'session',
            scopeId: sessionId,
            unit: payload.unit,
            amount: payload.amount
          });
          continue;
        }

        if (kind === 'travel_pace_set') {
          const payload = record.payload as { travelStateId: string; paceId: string };
          input.cadenceState.upsertTravelState({
            travelStateId: payload.travelStateId,
            sessionId,
            paceId: payload.paceId,
            status: 'active',
            metadataJson: JSON.stringify(payload)
          });
          input.cadenceState.upsertSession({
            ...session,
            activeTravelStateId: payload.travelStateId,
            lastProgressionSequence: Number(record.sequence)
          });
          continue;
        }

        if (kind === 'rest_started') {
          const payload = record.payload as {
            restStateId: string;
            restKindId: string;
            subjects: Array<{ kind: 'character'; id: string }>;
          };
          input.cadenceState.upsertRestState({
            restStateId: payload.restStateId,
            sessionId,
            restKindId: payload.restKindId,
            status: 'in_progress',
            metadataJson: JSON.stringify(payload)
          });
          input.cadenceState.upsertSession({
            ...session,
            activeRestStateId: payload.restStateId,
            lastProgressionSequence: Number(record.sequence)
          });
          continue;
        }

        if (kind === 'rest_completed' || kind === 'rest_interrupted') {
          const payload = record.payload as {
            restStateId: string;
            restKindId: string;
          };
          input.cadenceState.upsertRestState({
            restStateId: payload.restStateId,
            sessionId,
            restKindId: payload.restKindId,
            status: kind === 'rest_completed' ? 'completed' : 'interrupted',
            metadataJson: JSON.stringify(record.payload)
          });
          input.cadenceState.upsertSession({
            ...session,
            activeRestStateId: null,
            lastProgressionSequence: Number(record.sequence)
          });
        }
      }
    },
    buildSnapshot(sessionId: string): CadenceSnapshot {
      const session = input.cadenceState.getSession(sessionId);
      const activeEncounter = session?.activeEncounterId
        ? input.cadenceState.getEncounter(session.activeEncounterId)
        : null;
      const activeTravelState = session?.activeTravelStateId
        ? input.cadenceState.getActiveTravelState(sessionId)
        : null;
      const activeRestState = session?.activeRestStateId
        ? input.cadenceState.getActiveRestState(sessionId)
        : null;
      const primaryCounterKey = cadenceDefinitions.counters[0]?.id ?? null;
      const primaryCounter =
        activeEncounter && primaryCounterKey
          ? {
              counterKey: primaryCounterKey,
              value:
                input.cadenceState.getCounter({
                  scopeType: 'encounter',
                  scopeId: activeEncounter.encounterId,
                  counterKey: primaryCounterKey
                })?.value ?? null
            }
          : null;

      return {
        activeEncounter: activeEncounter
          ? {
              encounterId: activeEncounter.encounterId,
              activeCombatantId: activeEncounter.activeCombatantId,
              activeTurnNumber: activeEncounter.activeTurnNumber,
              primaryCounter,
              combatants: input.cadenceState
                .listEncounterCombatants(activeEncounter.encounterId)
                .map((combatant) => ({
                  combatantId: combatant.combatantId,
                  subject: combatant.subject,
                  displayName: combatant.displayName,
                  ...(combatant.sideKey ? { sideKey: combatant.sideKey } : {}),
                  ...(combatant.initiativeRank !== null
                    ? { initiativeRank: combatant.initiativeRank }
                    : {}),
                  ...(combatant.initiativeScore !== null
                    ? { initiativeScore: combatant.initiativeScore }
                    : {}),
                  participationStatus: combatant.participationStatus
                })),
              activeCombatantSlots: activeEncounter.activeCombatantId
                ? input.cadenceState.listCombatantSlots(
                    activeEncounter.encounterId,
                    activeEncounter.activeCombatantId
                  )
                : []
            }
          : null,
        activeTravel: activeTravelState ? { paceId: activeTravelState.paceId } : null,
        activeRest: activeRestState
          ? {
              restKindId: activeRestState.restKindId,
              status: activeRestState.status
            }
          : null,
        elapsed: input.cadenceState.listElapsedBySession(sessionId),
        counters: input.cadenceState.listCountersBySession(sessionId)
      };
    }
  };
}

function seedCadenceService(
  input: {
    cadenceDefinitions?: CadenceDefinitionsDocument;
  } = {}
) {
  const db = createDatabase(':memory:');
  runMigrations(db);

  const campaigns = createCampaignRepository(db);
  const sessions = createSessionRepository(db);
  const turns = createTurnRepository(db);
  const eventLog = createEventLog(db);
  const progression = createProgressionRepository(db);
  const cadenceState = createCadenceStateRepository(db) as CadenceStateStub;
  const cadenceDefinitions = input.cadenceDefinitions ?? createCadenceDefinitions();
  const projector = createProjectorStub({ cadenceState, cadenceDefinitions });
  const campaignId = campaigns.create({
    name: 'Ashfall',
    playMode: 'solo',
    activePolicyVersion: 1
  });
  const sessionId = sessions.create({
    campaignId,
    title: 'Session 1'
  });
  const turn = turns.start({
    sessionId,
    policyVersionId: 1
  });
  const effectService = {
    evaluateEffectExpiry: vi.fn(() => ({
      expiringEffectIds: [],
      durationUpdates: []
    })),
    expireEffects: vi.fn(() => ({
      expiredEffectIds: [],
      durationUpdates: [],
      reasonCode: 'cadence_progressed'
    }))
  };
  const recoveryService = {
    applyRecovery: vi.fn(() => ({
      subject: { kind: 'character' as const, id: 'pc_1' },
      recoveryId: 'breather',
      reasonCode: 'rest_completed',
      resourceChanges: [],
      effectChanges: []
    }))
  };
  const service = createCadenceService({
    sessionId,
    progression,
    cadenceState,
    projector,
    cadenceDefinitions,
    eventLog,
    listCharacterIds: () => ['pc_1'],
    effectService: {
      evaluateEffectExpiry: effectService.evaluateEffectExpiry,
      expireEffects: effectService.expireEffects
    },
    recoveryService: {
      applyRecovery: recoveryService.applyRecovery
    },
    getEventMetadata: () => ({
      turnId: turn.id,
      policyVersionId: 1
    }),
    transaction: <T>(work: () => T) => db.transaction(work)()
  });

  return {
    service,
    progression,
    cadenceState,
    effectService,
    recoveryService,
    eventLog,
    sessionId
  };
}

describe('createCadenceService', () => {
  it('starts combat, opens slots, and mirrors progression events', async () => {
    const { service, progression, eventLog, sessionId } = seedCadenceService();

    const result = await service.execute({
      kind: 'start_combat',
      encounterId: 'enc_1',
      counterKey: 'round',
      combatants: [
        {
          combatantId: 'pc_1',
          displayName: 'Nim',
          subject: { kind: 'character', id: 'pc_1' },
          sideKey: 'party'
        },
        {
          combatantId: 'npc_1',
          displayName: 'Bandit',
          subject: { kind: 'encounter_entity', id: 'npc_1' },
          sideKey: 'foes'
        }
      ],
      initiativeOrder: [
        { combatantId: 'pc_1', rank: 1, score: 15 },
        { combatantId: 'npc_1', rank: 2, score: 12 }
      ],
      activeCombatantId: 'pc_1'
    });

    expect(result.ok).toBe(true);
    expect(result.cadence.activeEncounter).toMatchObject({
      encounterId: 'enc_1',
      activeCombatantId: 'pc_1',
      activeTurnNumber: 1,
      primaryCounter: {
        counterKey: 'round',
        value: 1
      },
      activeCombatantSlots: expect.arrayContaining([
        { slotKey: 'main', state: 'open' },
        { slotKey: 'response', state: 'open' }
      ])
    });
    expect(result.cadence.activeEncounter?.combatants).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          combatantId: 'pc_1',
          subject: { kind: 'character', id: 'pc_1' }
        }),
        expect.objectContaining({
          combatantId: 'npc_1',
          subject: { kind: 'encounter_entity', id: 'npc_1' }
        })
      ])
    );
    expect(progression.listBySession(sessionId).map((record) => record.kind)).toEqual([
      'combat_started',
      'combatant_added',
      'combatant_added',
      'initiative_order_set',
      'round_advanced',
      'turn_started',
      'action_slot_opened',
      'action_slot_opened'
    ]);
    expect(eventLog.listRecent(sessionId, 1)[0]).toMatchObject({
      kind: 'progression_committed'
    });
  });

  it('uses the first module-defined counter as the encounter primary counter', async () => {
    const { service } = seedCadenceService({
      cadenceDefinitions: createCadenceDefinitions({
        counters: [{ id: 'exchange' }, { id: 'round' }]
      })
    });

    const result = await service.execute({
      kind: 'start_combat',
      encounterId: 'enc_1',
      counterKey: 'exchange',
      combatants: [
        {
          combatantId: 'pc_1',
          displayName: 'Nim',
          subject: { kind: 'character', id: 'pc_1' },
          sideKey: 'party'
        }
      ],
      initiativeOrder: [{ combatantId: 'pc_1', rank: 1, score: 15 }],
      activeCombatantId: 'pc_1'
    });

    expect(result.cadence.activeEncounter).toMatchObject({
      encounterId: 'enc_1',
      primaryCounter: {
        counterKey: 'exchange',
        value: 1
      }
    });
  });

  it('rejects initiative orders that reference combatants outside the encounter roster', async () => {
    const { service } = seedCadenceService();

    await expect(
      service.execute({
        kind: 'start_combat',
        encounterId: 'enc_bad',
        counterKey: 'round',
        combatants: [
          {
            combatantId: 'pc_1',
            displayName: 'Nim',
            subject: { kind: 'character', id: 'pc_1' },
            sideKey: 'party'
          }
        ],
        initiativeOrder: [
          { combatantId: 'pc_1', rank: 1, score: 15 },
          { combatantId: 'ghost', rank: 2, score: 12 }
        ],
        activeCombatantId: 'pc_1'
      })
    ).rejects.toThrow(/Encounter combatant not found: ghost/);

    await service.execute({
      kind: 'start_combat',
      encounterId: 'enc_1',
      counterKey: 'round',
      combatants: [
        {
          combatantId: 'pc_1',
          displayName: 'Nim',
          subject: { kind: 'character', id: 'pc_1' },
          sideKey: 'party'
        },
        {
          combatantId: 'npc_1',
          displayName: 'Bandit',
          subject: { kind: 'encounter_entity', id: 'npc_1' },
          sideKey: 'foes'
        }
      ],
      initiativeOrder: [
        { combatantId: 'pc_1', rank: 1, score: 15 },
        { combatantId: 'npc_1', rank: 2, score: 12 }
      ],
      activeCombatantId: 'pc_1'
    });

    await expect(
      service.execute({
        kind: 'set_initiative_order',
        encounterId: 'enc_1',
        order: [
          { combatantId: 'pc_1', rank: 1, score: 15 },
          { combatantId: 'ghost', rank: 2, score: 12 }
        ]
      })
    ).rejects.toThrow(/Encounter combatant not found: ghost/);
  });

  it('rejects consuming a slot that is not currently open', async () => {
    const { service } = seedCadenceService();

    await service.execute({
      kind: 'start_combat',
      encounterId: 'enc_1',
      counterKey: 'round',
      combatants: [
        {
          combatantId: 'pc_1',
          displayName: 'Nim',
          subject: { kind: 'character', id: 'pc_1' },
          sideKey: 'party'
        }
      ],
      initiativeOrder: [{ combatantId: 'pc_1', rank: 1, score: 15 }],
      activeCombatantId: 'pc_1'
    });
    await service.execute({
      kind: 'consume_action_slot',
      encounterId: 'enc_1',
      combatantId: 'pc_1',
      slotKey: 'main'
    });

    await expect(
      service.execute({
        kind: 'consume_action_slot',
        encounterId: 'enc_1',
        combatantId: 'pc_1',
        slotKey: 'main'
      })
    ).rejects.toThrow(/Slot is not open: main/);
  });

  it('rejects unknown cadence ids on writes', async () => {
    const { service } = seedCadenceService();

    await expect(
      service.execute({
        kind: 'start_combat',
        encounterId: 'enc_bad',
        counterKey: 'exchange',
        combatants: [
          {
            combatantId: 'pc_1',
            displayName: 'Nim',
            subject: { kind: 'character', id: 'pc_1' }
          }
        ],
        initiativeOrder: [{ combatantId: 'pc_1', rank: 1, score: 15 }],
        activeCombatantId: 'pc_1'
      })
    ).rejects.toThrow(/Unknown cadence counter: exchange/);

    await service.execute({
      kind: 'start_combat',
      encounterId: 'enc_1',
      counterKey: 'round',
      combatants: [
        {
          combatantId: 'pc_1',
          displayName: 'Nim',
          subject: { kind: 'character', id: 'pc_1' },
          sideKey: 'party'
        }
      ],
      initiativeOrder: [{ combatantId: 'pc_1', rank: 1, score: 15 }],
      activeCombatantId: 'pc_1'
    });

    await expect(
      service.execute({
        kind: 'advance_round',
        encounterId: 'enc_1',
        counterKey: 'exchange',
        amount: 1
      })
    ).rejects.toThrow(/Unknown cadence counter: exchange/);

    await expect(
      service.execute({
        kind: 'set_travel_pace',
        travelStateId: 'travel_bad',
        paceId: 'dash'
      })
    ).rejects.toThrow(/Unknown travel pace: dash/);

    await expect(
      service.execute({
        kind: 'start_rest',
        restStateId: 'rest_bad',
        restKindId: 'camp',
        subjects: [{ kind: 'character', id: 'pc_1' }]
      })
    ).rejects.toThrow(/Unknown rest kind: camp/);
  });

  it('rejects completing a rest whose persisted rest kind is unknown', async () => {
    const { service, cadenceState, sessionId } = seedCadenceService();

    cadenceState.upsertSession({
      sessionId,
      activeEncounterId: null,
      activeTravelStateId: null,
      activeRestStateId: 'rest_unknown',
      lastProgressionSequence: 0
    });
    cadenceState.upsertRestState({
      restStateId: 'rest_unknown',
      sessionId,
      restKindId: 'unknown',
      status: 'in_progress',
      metadataJson: JSON.stringify({
        subjects: [{ kind: 'character', id: 'pc_1' }]
      })
    });

    await expect(
      service.execute({
        kind: 'complete_rest',
        restStateId: 'rest_unknown',
        elapsed: {
          unit: 'minute',
          amount: 10
        },
        interrupted: false
      })
    ).rejects.toThrow(/Unknown rest kind: unknown/);
  });

  it('rejects combat turn mutations for combatants outside the encounter roster', async () => {
    const { service } = seedCadenceService();

    await expect(
      service.execute({
        kind: 'start_combat',
        encounterId: 'enc_bad',
        counterKey: 'round',
        combatants: [
          {
            combatantId: 'pc_1',
            displayName: 'Nim',
            subject: { kind: 'character', id: 'pc_1' }
          }
        ],
        initiativeOrder: [{ combatantId: 'pc_1', rank: 1, score: 15 }],
        activeCombatantId: 'ghost'
      })
    ).rejects.toThrow(/Encounter combatant not found: ghost/);

    await service.execute({
      kind: 'start_combat',
      encounterId: 'enc_1',
      counterKey: 'round',
      combatants: [
        {
          combatantId: 'pc_1',
          displayName: 'Nim',
          subject: { kind: 'character', id: 'pc_1' },
          sideKey: 'party'
        }
      ],
      initiativeOrder: [{ combatantId: 'pc_1', rank: 1, score: 15 }],
      activeCombatantId: 'pc_1'
    });

    await expect(
      service.execute({
        kind: 'start_combat_turn',
        encounterId: 'enc_1',
        combatantId: 'ghost',
        turnNumber: 2
      })
    ).rejects.toThrow(/Encounter combatant not found: ghost/);
  });

  it('clears the active combatant and its slots when that combatant is removed', async () => {
    const { service } = seedCadenceService();

    await service.execute({
      kind: 'start_combat',
      encounterId: 'enc_1',
      counterKey: 'round',
      combatants: [
        {
          combatantId: 'pc_1',
          displayName: 'Nim',
          subject: { kind: 'character', id: 'pc_1' },
          sideKey: 'party'
        },
        {
          combatantId: 'npc_1',
          displayName: 'Bandit',
          subject: { kind: 'encounter_entity', id: 'npc_1' },
          sideKey: 'foes'
        }
      ],
      initiativeOrder: [
        { combatantId: 'pc_1', rank: 1, score: 15 },
        { combatantId: 'npc_1', rank: 2, score: 12 }
      ],
      activeCombatantId: 'pc_1'
    });

    const result = await service.execute({
      kind: 'remove_combatant',
      encounterId: 'enc_1',
      combatantId: 'pc_1'
    });

    expect(result.cadence.activeEncounter).toMatchObject({
      encounterId: 'enc_1',
      activeCombatantId: null,
      activeCombatantSlots: []
    });
    expect(result.cadence.activeEncounter?.combatants).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          combatantId: 'pc_1',
          participationStatus: 'removed'
        })
      ])
    );
  });

  it('derives elapsed-time expiry contexts when time advances', async () => {
    const { service, effectService } = seedCadenceService();

    await service.execute({
      kind: 'advance_time',
      unit: 'minute',
      amount: 10
    });

    expect(effectService.evaluateEffectExpiry).toHaveBeenCalledWith({
      subject: { kind: 'character', id: 'pc_1' },
      context: {
        kind: 'elapsed_time',
        unit: 'minute',
        amount: 10
      }
    });
    expect(effectService.expireEffects).toHaveBeenCalledWith({
      effectStateIds: [],
      durationUpdates: [],
      reasonCode: 'cadence_progressed'
    });
  });

  it('derives round-expiry contexts using combatant subjects from cadence state', async () => {
    const { service, effectService } = seedCadenceService();

    await service.execute({
      kind: 'start_combat',
      encounterId: 'enc_1',
      counterKey: 'round',
      combatants: [
        {
          combatantId: 'pc_1',
          displayName: 'Nim',
          subject: { kind: 'character', id: 'pc_1' },
          sideKey: 'party'
        },
        {
          combatantId: 'npc_1',
          displayName: 'Bandit',
          subject: { kind: 'encounter_entity', id: 'npc_1' },
          sideKey: 'foes'
        }
      ],
      initiativeOrder: [
        { combatantId: 'pc_1', rank: 1, score: 15 },
        { combatantId: 'npc_1', rank: 2, score: 12 }
      ],
      activeCombatantId: 'pc_1'
    });

    effectService.evaluateEffectExpiry.mockClear();
    effectService.expireEffects.mockClear();

    await service.execute({
      kind: 'advance_round',
      encounterId: 'enc_1',
      counterKey: 'round',
      amount: 1
    });

    expect(effectService.evaluateEffectExpiry).toHaveBeenCalledTimes(2);
    expect(effectService.evaluateEffectExpiry).toHaveBeenNthCalledWith(1, {
      subject: { kind: 'character', id: 'pc_1' },
      context: {
        kind: 'step_advanced',
        counter: 'round',
        amount: 1
      }
    });
    expect(effectService.evaluateEffectExpiry).toHaveBeenNthCalledWith(2, {
      subject: { kind: 'encounter_entity', id: 'npc_1' },
      context: {
        kind: 'step_advanced',
        counter: 'round',
        amount: 1
      }
    });
    expect(effectService.expireEffects).toHaveBeenCalledTimes(2);
  });

  it('tracks travel pace and completes rests with recovery application', async () => {
    const { service, recoveryService, cadenceState, progression, sessionId } = seedCadenceService();

    const travelResult = await service.execute({
      kind: 'set_travel_pace',
      travelStateId: 'travel_1',
      paceId: 'steady'
    });

    expect(travelResult.cadence.activeTravel).toEqual({ paceId: 'steady' });

    await service.execute({
      kind: 'start_rest',
      restStateId: 'rest_1',
      restKindId: 'breather',
      subjects: [{ kind: 'character', id: 'pc_1' }]
    });

    const result = await service.execute({
      kind: 'complete_rest',
      restStateId: 'rest_1',
      elapsed: {
        unit: 'minute',
        amount: 10
      },
      interrupted: false
    });

    expect(result.derivedContexts).toEqual([
      {
        kind: 'recovery_completed',
        recoveryId: 'breather'
      }
    ]);
    expect(cadenceState.getActiveRestState(sessionId)).toBeNull();
    expect(progression.listBySession(sessionId)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'rest_started',
          payload: expect.objectContaining({
            restStateId: 'rest_1',
            restKindId: 'breather',
            subjects: [{ kind: 'character', id: 'pc_1' }]
          })
        }),
        expect.objectContaining({
          kind: 'rest_completed',
          payload: expect.objectContaining({
            restStateId: 'rest_1',
            restKindId: 'breather',
            subjects: [{ kind: 'character', id: 'pc_1' }],
            completionRecoveries: ['breather']
          })
        })
      ])
    );
    expect(recoveryService.applyRecovery).toHaveBeenCalledWith({
      subject: { kind: 'character', id: 'pc_1' },
      recoveryId: 'breather',
      context: {
        elapsed: {
          unit: 'minute',
          amount: 10
        },
        interrupted: false
      },
      reasonCode: 'rest_completed'
    });
  });

  it('rolls back progression writes when the mirrored audit event append fails', async () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const sessions = createSessionRepository(db);
    const turns = createTurnRepository(db);
    const progression = createProgressionRepository(db);
    const cadenceState = createCadenceStateRepository(db) as CadenceStateStub;
    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      activePolicyVersion: 1
    });
    const sessionId = sessions.create({
      campaignId,
      title: 'Session 1'
    });
    const turn = turns.start({
      sessionId,
      policyVersionId: 1
    });
    const service = createCadenceService({
      sessionId,
      progression,
      cadenceState,
      projector: {
        applyRecords() {
          return undefined;
        },
        buildSnapshot() {
          return {
            activeEncounter: null,
            activeTravel: null,
            activeRest: null,
            elapsed: [],
            counters: []
          };
        }
      },
      cadenceDefinitions: {
        counters: [],
        actionSlots: [],
        travelPaces: [{ id: 'steady' }],
        restKinds: [],
        initiative: undefined
      },
      eventLog: {
        append() {
          throw new Error('event log unavailable');
        }
      },
      listCharacterIds: () => ['pc_1'],
      effectService: {
        evaluateEffectExpiry() {
          return {
            expiringEffectIds: [],
            durationUpdates: []
          };
        },
        expireEffects() {
          return {
            expiredEffectIds: [],
            durationUpdates: [],
            reasonCode: 'cadence_progressed'
          };
        }
      },
      recoveryService: {
        applyRecovery() {
          return {
            subject: { kind: 'character', id: 'pc_1' },
            recoveryId: 'breather',
            reasonCode: 'rest_completed',
            resourceChanges: [],
            effectChanges: []
          };
        }
      },
      getEventMetadata: () => ({
        turnId: turn.id,
        policyVersionId: 1
      }),
      transaction: <T>(work: () => T) => db.transaction(work)()
    });

    await expect(
      service.execute({
        kind: 'advance_time',
        unit: 'minute',
        amount: 10
      })
    ).rejects.toThrow(/event log unavailable/);
    expect(progression.listBySession(sessionId)).toEqual([]);
    expect(cadenceState.getSession(sessionId)).toBeNull();
  });
});
