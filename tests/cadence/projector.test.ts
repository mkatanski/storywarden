import { describe, expect, it } from 'vitest';
import { createDatabase, runMigrations } from '../../src/db/database.js';
import { createCampaignRepository } from '../../src/db/repositories/campaign-repository.js';
import { createSessionRepository } from '../../src/db/repositories/session-repository.js';
import { createCadenceStateRepository } from '../../src/db/repositories/cadence-state-repository.js';
import { createCadenceProjector } from '../../src/cadence/projector.js';
import type { CadenceDefinitionsDocument } from '../../src/cadence/types.js';

const cadenceDefinitions: CadenceDefinitionsDocument = {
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
  restKinds: [{ id: 'breather', completionRecoveries: ['breather'] }]
};

describe('createCadenceProjector', () => {
  it('projects combat, elapsed, counter, travel, and rest state from progression records', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const sessions = createSessionRepository(db);
    const cadenceState = createCadenceStateRepository(db);
    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0'
    });
    const sessionId = sessions.create({
      campaignId,
      title: 'Session 1'
    });

    const projector = createCadenceProjector({
      state: cadenceState,
      cadenceDefinitions
    });

    projector.applyRecords(sessionId, [
      {
        id: 'rec_1',
        sessionId,
        sequence: 1,
        scopeType: 'encounter',
        scopeId: 'enc_1',
        kind: 'combat_started',
        payload: { encounterId: 'enc_1' },
        originTurnId: 'turn_1',
        originPolicyVersionId: 1,
        createdAt: '2026-04-19T10:00:00.000Z'
      },
      {
        id: 'rec_2',
        sessionId,
        sequence: 2,
        scopeType: 'encounter',
        scopeId: 'enc_1',
        kind: 'combatant_added',
        payload: {
          combatantId: 'pc_1',
          displayName: 'Nim',
          sideKey: 'party',
          subject: {
            kind: 'character',
            id: 'pc_1'
          }
        },
        originTurnId: 'turn_1',
        originPolicyVersionId: 1,
        createdAt: '2026-04-19T10:00:01.000Z'
      },
      {
        id: 'rec_3',
        sessionId,
        sequence: 3,
        scopeType: 'encounter',
        scopeId: 'enc_1',
        kind: 'initiative_order_set',
        payload: {
          order: [
            {
              combatantId: 'pc_1',
              rank: 1,
              score: 14
            }
          ]
        },
        originTurnId: 'turn_1',
        originPolicyVersionId: 1,
        createdAt: '2026-04-19T10:00:02.000Z'
      },
      {
        id: 'rec_4',
        sessionId,
        sequence: 4,
        scopeType: 'encounter',
        scopeId: 'enc_1',
        kind: 'round_advanced',
        payload: {
          counterKey: 'round',
          amount: 1
        },
        originTurnId: 'turn_1',
        originPolicyVersionId: 1,
        createdAt: '2026-04-19T10:00:03.000Z'
      },
      {
        id: 'rec_5',
        sessionId,
        sequence: 5,
        scopeType: 'encounter',
        scopeId: 'enc_1',
        kind: 'turn_started',
        payload: {
          combatantId: 'pc_1',
          turnNumber: 1
        },
        originTurnId: 'turn_1',
        originPolicyVersionId: 1,
        createdAt: '2026-04-19T10:00:04.000Z'
      },
      {
        id: 'rec_6',
        sessionId,
        sequence: 6,
        scopeType: 'combatant',
        scopeId: 'pc_1',
        kind: 'action_slot_opened',
        payload: {
          encounterId: 'enc_1',
          combatantId: 'pc_1',
          slotKey: 'main'
        },
        originTurnId: 'turn_1',
        originPolicyVersionId: 1,
        createdAt: '2026-04-19T10:00:05.000Z'
      },
      {
        id: 'rec_7',
        sessionId,
        sequence: 7,
        scopeType: 'session',
        scopeId: sessionId,
        kind: 'time_advanced',
        payload: {
          unit: 'minute',
          amount: 10
        },
        originTurnId: 'turn_1',
        originPolicyVersionId: 1,
        createdAt: '2026-04-19T10:00:06.000Z'
      },
      {
        id: 'rec_8',
        sessionId,
        sequence: 8,
        scopeType: 'session',
        scopeId: sessionId,
        kind: 'travel_pace_set',
        payload: {
          travelStateId: 'travel_1',
          paceId: 'cautious'
        },
        originTurnId: 'turn_1',
        originPolicyVersionId: 1,
        createdAt: '2026-04-19T10:00:07.000Z'
      },
      {
        id: 'rec_9',
        sessionId,
        sequence: 9,
        scopeType: 'session',
        scopeId: sessionId,
        kind: 'rest_started',
        payload: {
          restStateId: 'rest_1',
          restKindId: 'breather',
          subjects: [{ kind: 'character', id: 'pc_1' }]
        },
        originTurnId: 'turn_1',
        originPolicyVersionId: 1,
        createdAt: '2026-04-19T10:00:08.000Z'
      }
    ]);

    expect(projector.buildSnapshot(sessionId)).toMatchObject({
      activeEncounter: {
        encounterId: 'enc_1',
        activeCombatantId: 'pc_1',
        activeTurnNumber: 1,
        primaryCounter: {
          counterKey: 'round',
          value: 1
        },
        combatants: [
          expect.objectContaining({
            combatantId: 'pc_1',
            displayName: 'Nim',
            subject: {
              kind: 'character',
              id: 'pc_1'
            },
            initiativeRank: 1,
            initiativeScore: 14
          })
        ],
        activeCombatantSlots: [
          {
            slotKey: 'main',
            state: 'open'
          }
        ]
      },
      activeTravel: {
        paceId: 'cautious'
      },
      activeRest: {
        restKindId: 'breather',
        status: 'in_progress'
      },
      elapsed: [
        {
          scopeType: 'session',
          scopeId: sessionId,
          unit: 'minute',
          totalAmount: 10
        }
      ],
      counters: [
        {
          scopeType: 'encounter',
          scopeId: 'enc_1',
          counterKey: 'round',
          value: 1
        }
      ]
    });
  });

  it('surfaces the module-defined primary encounter counter instead of assuming round', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const sessions = createSessionRepository(db);
    const cadenceState = createCadenceStateRepository(db);
    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0'
    });
    const sessionId = sessions.create({
      campaignId,
      title: 'Session 2'
    });

    const projector = createCadenceProjector({
      state: cadenceState,
      cadenceDefinitions: {
        ...cadenceDefinitions,
        counters: [{ id: 'exchange' }]
      }
    });

    projector.applyRecords(sessionId, [
      {
        id: 'rec_exchange_1',
        sessionId,
        sequence: 1,
        scopeType: 'encounter',
        scopeId: 'enc_exchange',
        kind: 'combat_started',
        payload: { encounterId: 'enc_exchange' },
        originTurnId: 'turn_exchange',
        originPolicyVersionId: 1,
        createdAt: '2026-04-19T10:10:00.000Z'
      },
      {
        id: 'rec_exchange_2',
        sessionId,
        sequence: 2,
        scopeType: 'encounter',
        scopeId: 'enc_exchange',
        kind: 'combatant_added',
        payload: {
          combatantId: 'pc_1',
          displayName: 'Nim',
          subject: {
            kind: 'character',
            id: 'pc_1'
          }
        },
        originTurnId: 'turn_exchange',
        originPolicyVersionId: 1,
        createdAt: '2026-04-19T10:10:01.000Z'
      },
      {
        id: 'rec_exchange_3',
        sessionId,
        sequence: 3,
        scopeType: 'encounter',
        scopeId: 'enc_exchange',
        kind: 'round_advanced',
        payload: {
          counterKey: 'exchange',
          amount: 1
        },
        originTurnId: 'turn_exchange',
        originPolicyVersionId: 1,
        createdAt: '2026-04-19T10:10:02.000Z'
      }
    ]);

    expect(projector.buildSnapshot(sessionId)).toMatchObject({
      activeEncounter: {
        encounterId: 'enc_exchange',
        primaryCounter: {
          counterKey: 'exchange',
          value: 1
        }
      }
    });
  });

  it('preserves encounter-entity combatant subjects in state and snapshots', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const sessions = createSessionRepository(db);
    const cadenceState = createCadenceStateRepository(db);
    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0'
    });
    const sessionId = sessions.create({
      campaignId,
      title: 'Session Subject Seam'
    });

    const projector = createCadenceProjector({
      state: cadenceState,
      cadenceDefinitions
    });

    projector.applyRecords(sessionId, [
      {
        id: 'rec_subject_1',
        sessionId,
        sequence: 1,
        scopeType: 'encounter',
        scopeId: 'enc_subject',
        kind: 'combat_started',
        payload: { encounterId: 'enc_subject' },
        originTurnId: 'turn_subject',
        originPolicyVersionId: 1,
        createdAt: '2026-04-19T10:15:00.000Z'
      },
      {
        id: 'rec_subject_2',
        sessionId,
        sequence: 2,
        scopeType: 'encounter',
        scopeId: 'enc_subject',
        kind: 'combatant_added',
        payload: {
          combatantId: 'npc_1',
          displayName: 'Bandit',
          sideKey: 'foes',
          subject: {
            kind: 'encounter_entity',
            id: 'npc_1'
          }
        },
        originTurnId: 'turn_subject',
        originPolicyVersionId: 1,
        createdAt: '2026-04-19T10:15:01.000Z'
      }
    ]);

    expect(cadenceState.listEncounterCombatants('enc_subject')).toEqual([
      expect.objectContaining({
        combatantId: 'npc_1',
        subject: {
          kind: 'encounter_entity',
          id: 'npc_1'
        }
      })
    ]);
    expect(cadenceState.listEncounterCombatants('enc_subject')[0]).not.toHaveProperty(
      'characterId'
    );
    expect(projector.buildSnapshot(sessionId)).toMatchObject({
      activeEncounter: {
        encounterId: 'enc_subject',
        combatants: [
          expect.objectContaining({
            combatantId: 'npc_1',
            subject: {
              kind: 'encounter_entity',
              id: 'npc_1'
            }
          })
        ]
      }
    });
  });

  it('uses canonical session pointers for active travel and rest snapshots', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const sessions = createSessionRepository(db);
    const cadenceState = createCadenceStateRepository(db);
    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0'
    });
    const sessionId = sessions.create({
      campaignId,
      title: 'Session 3'
    });

    cadenceState.upsertSession({
      sessionId,
      activeEncounterId: null,
      activeTravelStateId: 'travel_1',
      activeRestStateId: 'rest_1',
      lastProgressionSequence: 0
    });
    cadenceState.upsertTravelState({
      travelStateId: 'travel_1',
      sessionId,
      paceId: 'steady',
      status: 'active',
      metadataJson: '{}'
    });
    cadenceState.upsertTravelState({
      travelStateId: 'travel_2',
      sessionId,
      paceId: 'cautious',
      status: 'active',
      metadataJson: '{}'
    });
    cadenceState.upsertRestState({
      restStateId: 'rest_1',
      sessionId,
      restKindId: 'breather',
      status: 'in_progress',
      metadataJson: '{}'
    });
    cadenceState.upsertRestState({
      restStateId: 'rest_2',
      sessionId,
      restKindId: 'camp',
      status: 'in_progress',
      metadataJson: '{}'
    });

    const projector = createCadenceProjector({
      state: cadenceState,
      cadenceDefinitions: {
        ...cadenceDefinitions,
        restKinds: [
          { id: 'breather', completionRecoveries: ['breather'] },
          { id: 'camp', completionRecoveries: [] }
        ]
      }
    });

    expect(projector.buildSnapshot(sessionId)).toMatchObject({
      activeTravel: {
        paceId: 'steady'
      },
      activeRest: {
        restKindId: 'breather',
        status: 'in_progress'
      }
    });
  });

  it('closes prior travel and rest rows when newer ones become active', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const sessions = createSessionRepository(db);
    const cadenceState = createCadenceStateRepository(db);
    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0'
    });
    const sessionId = sessions.create({
      campaignId,
      title: 'Session 4'
    });

    const projector = createCadenceProjector({
      state: cadenceState,
      cadenceDefinitions: {
        ...cadenceDefinitions,
        restKinds: [
          { id: 'breather', completionRecoveries: ['breather'] },
          { id: 'camp', completionRecoveries: [] }
        ]
      }
    });

    projector.applyRecords(sessionId, [
      {
        id: 'rec_travel_1',
        sessionId,
        sequence: 1,
        scopeType: 'session',
        scopeId: sessionId,
        kind: 'travel_pace_set',
        payload: {
          travelStateId: 'travel_1',
          paceId: 'steady'
        },
        originTurnId: 'turn_1',
        originPolicyVersionId: 1,
        createdAt: '2026-04-19T10:20:00.000Z'
      },
      {
        id: 'rec_travel_2',
        sessionId,
        sequence: 2,
        scopeType: 'session',
        scopeId: sessionId,
        kind: 'travel_pace_set',
        payload: {
          travelStateId: 'travel_2',
          paceId: 'cautious'
        },
        originTurnId: 'turn_1',
        originPolicyVersionId: 1,
        createdAt: '2026-04-19T10:20:01.000Z'
      },
      {
        id: 'rec_rest_1',
        sessionId,
        sequence: 3,
        scopeType: 'session',
        scopeId: sessionId,
        kind: 'rest_started',
        payload: {
          restStateId: 'rest_1',
          restKindId: 'breather',
          subjects: [{ kind: 'character', id: 'pc_1' }]
        },
        originTurnId: 'turn_1',
        originPolicyVersionId: 1,
        createdAt: '2026-04-19T10:20:02.000Z'
      },
      {
        id: 'rec_rest_2',
        sessionId,
        sequence: 4,
        scopeType: 'session',
        scopeId: sessionId,
        kind: 'rest_started',
        payload: {
          restStateId: 'rest_2',
          restKindId: 'camp',
          subjects: [{ kind: 'character', id: 'pc_1' }]
        },
        originTurnId: 'turn_1',
        originPolicyVersionId: 1,
        createdAt: '2026-04-19T10:20:03.000Z'
      }
    ]);

    expect(
      db
        .prepare(
          `SELECT status
         FROM travel_states
         WHERE travel_state_id = ?`
        )
        .get('travel_1') as { status: string } | undefined
    ).toEqual({ status: 'ended' });
    expect(
      db
        .prepare(
          `SELECT status
         FROM rest_states
         WHERE rest_state_id = ?`
        )
        .get('rest_1') as { status: string } | undefined
    ).toEqual({ status: 'interrupted' });
    expect(projector.buildSnapshot(sessionId)).toMatchObject({
      activeTravel: {
        paceId: 'cautious'
      },
      activeRest: {
        restKindId: 'camp',
        status: 'in_progress'
      }
    });
  });

  it('clears active combatant state when the active combatant is removed', () => {
    const db = createDatabase(':memory:');
    runMigrations(db);

    const campaigns = createCampaignRepository(db);
    const sessions = createSessionRepository(db);
    const cadenceState = createCadenceStateRepository(db);
    const campaignId = campaigns.create({
      name: 'Ashfall',
      playMode: 'solo',
      systemModuleId: 'example-fantasy',
      systemModuleVersion: '0.2.0'
    });
    const sessionId = sessions.create({
      campaignId,
      title: 'Session 5'
    });

    const projector = createCadenceProjector({
      state: cadenceState,
      cadenceDefinitions
    });

    projector.applyRecords(sessionId, [
      {
        id: 'rec_remove_1',
        sessionId,
        sequence: 1,
        scopeType: 'encounter',
        scopeId: 'enc_1',
        kind: 'combat_started',
        payload: { encounterId: 'enc_1' },
        originTurnId: 'turn_1',
        originPolicyVersionId: 1,
        createdAt: '2026-04-19T10:30:00.000Z'
      },
      {
        id: 'rec_remove_2',
        sessionId,
        sequence: 2,
        scopeType: 'encounter',
        scopeId: 'enc_1',
        kind: 'combatant_added',
        payload: {
          combatantId: 'pc_1',
          displayName: 'Nim',
          subject: {
            kind: 'character',
            id: 'pc_1'
          }
        },
        originTurnId: 'turn_1',
        originPolicyVersionId: 1,
        createdAt: '2026-04-19T10:30:01.000Z'
      },
      {
        id: 'rec_remove_3',
        sessionId,
        sequence: 3,
        scopeType: 'encounter',
        scopeId: 'enc_1',
        kind: 'round_advanced',
        payload: {
          counterKey: 'round',
          amount: 1
        },
        originTurnId: 'turn_1',
        originPolicyVersionId: 1,
        createdAt: '2026-04-19T10:30:02.000Z'
      },
      {
        id: 'rec_remove_4',
        sessionId,
        sequence: 4,
        scopeType: 'encounter',
        scopeId: 'enc_1',
        kind: 'turn_started',
        payload: {
          combatantId: 'pc_1',
          turnNumber: 1
        },
        originTurnId: 'turn_1',
        originPolicyVersionId: 1,
        createdAt: '2026-04-19T10:30:03.000Z'
      },
      {
        id: 'rec_remove_5',
        sessionId,
        sequence: 5,
        scopeType: 'combatant',
        scopeId: 'pc_1',
        kind: 'action_slot_opened',
        payload: {
          encounterId: 'enc_1',
          combatantId: 'pc_1',
          slotKey: 'main'
        },
        originTurnId: 'turn_1',
        originPolicyVersionId: 1,
        createdAt: '2026-04-19T10:30:04.000Z'
      },
      {
        id: 'rec_remove_6',
        sessionId,
        sequence: 6,
        scopeType: 'encounter',
        scopeId: 'enc_1',
        kind: 'combatant_removed',
        payload: {
          combatantId: 'pc_1'
        },
        originTurnId: 'turn_1',
        originPolicyVersionId: 1,
        createdAt: '2026-04-19T10:30:05.000Z'
      }
    ]);

    expect(projector.buildSnapshot(sessionId)).toMatchObject({
      activeEncounter: {
        encounterId: 'enc_1',
        activeCombatantId: null,
        activeCombatantSlots: [],
        combatants: [
          expect.objectContaining({
            combatantId: 'pc_1',
            participationStatus: 'removed'
          })
        ]
      }
    });
  });
});
