import { afterEach, describe, it } from 'vitest';
import { TurnRepository } from '@storywarden/audit';
import { CharacterRepository } from '@storywarden/characters';
import { seedEncounterEntity } from '@storywarden/characters/testing';
import { seedCampaign, seedSession } from '@storywarden/core/testing';
import type { SessionContext } from '@storywarden/shared/domain';
import { defined, expect } from '@storywarden/shared/testing';
import { closeCombat, openCombat } from '../../testing/combat-fixture';
import { combatPin } from '../../testing/combat-systems';
import type { ProgressionRepository } from '../ports/progression.repository';

/**
 * Records that `pc_1` started the rest `rest_1` of the kind `restKindId`, as the first record of
 * the session, without the rules a command would check.
 */
function recordRestStarted(
  progression: ProgressionRepository,
  session: SessionContext,
  restKindId: string
) {
  const turn = defined(session.turn, 'turn');

  return progression.appendBatch({
    sessionId: session.sessionId,
    afterSequence: 0,
    originTurnId: turn.turnId,
    originPolicyVersionId: turn.policyVersionId,
    records: [
      {
        scopeType: 'session',
        scopeId: session.sessionId,
        kind: 'rest_started',
        payload: {
          restStateId: 'rest_1',
          restKindId,
          subjects: [{ kind: 'character', id: 'pc_1' }]
        }
      }
    ]
  });
}

/** The fixture's session, and a session of another campaign on the same database, in a turn. */
async function openTwoSessions() {
  const combat = await openCombat();
  const campaignId = seedCampaign(combat.db, {
    systemModuleId: combatPin.systemModuleId,
    systemModuleVersion: combatPin.systemModuleVersion
  });
  const sessionId = seedSession(combat.db, { campaignId });

  combat.moduleRef.get<CharacterRepository>(CharacterRepository).upsert({
    id: 'pc_other',
    campaignId,
    systemModuleId: combatPin.systemModuleId,
    systemModuleVersion: combatPin.systemModuleVersion,
    kind: 'player',
    sheetVersion: 1,
    moduleSheet: {}
  });
  const turn = combat.moduleRef
    .get<TurnRepository>(TurnRepository)
    .start({ sessionId, policyVersionId: 1 });
  const other: SessionContext = {
    campaignId,
    system: combatPin,
    sessionId,
    turn: { turnId: turn.id, policyVersionId: 1 }
  };

  return { ...combat, other };
}

const nimRests = [{ kind: 'character' as const, id: 'pc_1' }];
const otherCampaignRests = [{ kind: 'character' as const, id: 'pc_other' }];

afterEach(closeCombat);

describe('combat commands', () => {
  it('rejects initiative orders that reference combatants outside the encounter roster', async () => {
    const { execute, session } = await openCombat();

    await expect(
      execute(session, {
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

    await execute(session, {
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
      execute(session, {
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
    const { execute, session } = await openCombat();

    await execute(session, {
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
    await execute(session, {
      kind: 'consume_action_slot',
      encounterId: 'enc_1',
      combatantId: 'pc_1',
      slotKey: 'main'
    });

    await expect(
      execute(session, {
        kind: 'consume_action_slot',
        encounterId: 'enc_1',
        combatantId: 'pc_1',
        slotKey: 'main'
      })
    ).rejects.toThrow(/Slot is not open: main/);
  });

  it('rejects unknown combat definition ids on writes', async () => {
    const { execute, session } = await openCombat();

    await expect(
      execute(session, {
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

    await execute(session, {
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
      execute(session, {
        kind: 'advance_round',
        encounterId: 'enc_1',
        counterKey: 'exchange',
        amount: 1
      })
    ).rejects.toThrow(/Unknown cadence counter: exchange/);

    await expect(
      execute(session, {
        kind: 'set_travel_pace',
        travelStateId: 'travel_bad',
        paceId: 'dash'
      })
    ).rejects.toThrow(/Unknown travel pace: dash/);

    await expect(
      execute(session, {
        kind: 'start_rest',
        restStateId: 'rest_bad',
        restKindId: 'camp',
        subjects: [{ kind: 'character', id: 'pc_1' }]
      })
    ).rejects.toThrow(/Unknown rest kind: camp/);
  });

  it('rejects completing a rest whose recorded rest kind is unknown', async () => {
    const { execute, session, progression } = await openCombat();

    // The pinned module no longer declares the kind the rest started with.
    recordRestStarted(progression, session, 'unknown');

    await expect(
      execute(session, {
        kind: 'complete_rest',
        restStateId: 'rest_1',
        elapsed: {
          unit: 'minute',
          amount: 10
        },
        interrupted: false
      })
    ).rejects.toThrow(/Unknown rest kind: unknown/);
  });

  it('rejects a progression payload that fails validation and commits nothing', async () => {
    const { execute, session, progression, effectService, combatState, sessionId } =
      await openCombat();

    await expect(
      execute(session, {
        kind: 'advance_time',
        unit: 'minute',
        amount: Number.NaN
      })
    ).rejects.toThrow(/Invalid progression record "time_advanced"[\s\S]*payload\.amount/);
    expect(progression.listBySession(sessionId)).toEqual([]);
    expect(combatState.getSession(sessionId)).toBeNull();
    expect(effectService.evaluateEffectExpiry).not.toHaveBeenCalled();
  });

  it("refuses the travel or rest id of another session, and leaves that session's state as it was", async () => {
    const { execute, session, other, combatState, progression } = await openTwoSessions();

    await execute(session, {
      kind: 'set_travel_pace',
      travelStateId: 'travel_1',
      paceId: 'steady'
    });
    await execute(session, {
      kind: 'start_rest',
      restStateId: 'rest_1',
      restKindId: 'breather',
      subjects: nimRests
    });

    await expect(
      execute(other, { kind: 'set_travel_pace', travelStateId: 'travel_1', paceId: 'cautious' })
    ).rejects.toThrow('Travel state belongs to another session: travel_1');
    await expect(
      execute(other, {
        kind: 'start_rest',
        restStateId: 'rest_1',
        restKindId: 'breather',
        subjects: otherCampaignRests
      })
    ).rejects.toThrow('Rest state belongs to another session: rest_1');
    expect(progression.listBySession(other.sessionId)).toEqual([]);
    expect(combatState.getTravelState('travel_1')).toMatchObject({
      sessionId: session.sessionId,
      paceId: 'steady',
      status: 'active'
    });
    expect(combatState.getRestState('rest_1')).toMatchObject({
      sessionId: session.sessionId,
      status: 'in_progress'
    });
  });

  it("refuses a combatant of another campaign's character or another session's entity, and commits nothing", async () => {
    const { db, execute, session, other, combatState, progression } = await openTwoSessions();
    const nim = { combatantId: 'pc_1', displayName: 'Nim', subject: nimRests[0] };

    seedEncounterEntity(db, { sessionId: other.sessionId, id: 'wolf_other_session' });

    await expect(
      execute(session, {
        kind: 'start_combat',
        encounterId: 'enc_1',
        counterKey: 'round',
        combatants: [
          nim,
          { combatantId: 'pc_other', displayName: 'Ash', subject: otherCampaignRests[0] }
        ],
        initiativeOrder: [{ combatantId: 'pc_1', rank: 1 }],
        activeCombatantId: 'pc_1'
      })
    ).rejects.toThrow('Character not found: pc_other');
    expect(progression.listBySession(session.sessionId)).toEqual([]);
    expect(combatState.getEncounter('enc_1')).toBeNull();

    await execute(session, {
      kind: 'start_combat',
      encounterId: 'enc_1',
      counterKey: 'round',
      combatants: [nim],
      initiativeOrder: [{ combatantId: 'pc_1', rank: 1 }],
      activeCombatantId: 'pc_1'
    });
    const recordsBefore = progression.listBySession(session.sessionId);

    await expect(
      execute(session, {
        kind: 'add_combatant',
        encounterId: 'enc_1',
        combatantId: 'wolf_other_session',
        displayName: 'Wolf',
        subject: { kind: 'encounter_entity', id: 'wolf_other_session' }
      })
    ).rejects.toThrow('Encounter entity not found: wolf_other_session');
    expect(progression.listBySession(session.sessionId)).toEqual(recordsBefore);
    expect(combatState.listEncounterCombatants('enc_1').map((c) => c.combatantId)).toEqual([
      'pc_1'
    ]);
  });

  it('adds an entity the session instantiated into another of its encounters', async () => {
    const { execute, session, combatState } = await openCombat();

    await execute(session, {
      kind: 'start_combat',
      encounterId: 'enc_2',
      counterKey: 'round',
      combatants: [
        { combatantId: 'pc_1', displayName: 'Nim', subject: nimRests[0] },
        // The fixture's `npc_1` was instantiated into an encounter of its own, which never started.
        {
          combatantId: 'npc_1',
          displayName: 'Bandit',
          subject: { kind: 'encounter_entity', id: 'npc_1' }
        }
      ],
      initiativeOrder: [{ combatantId: 'pc_1', rank: 1 }],
      activeCombatantId: 'pc_1'
    });

    expect(combatState.listEncounterCombatants('enc_2').map((c) => c.combatantId)).toEqual(
      expect.arrayContaining(['pc_1', 'npc_1'])
    );
  });

  it("refuses a rest of another campaign's character, and commits nothing", async () => {
    const { execute, other, combatState, progression } = await openTwoSessions();

    await expect(
      execute(other, {
        kind: 'start_rest',
        restStateId: 'rest_1',
        restKindId: 'breather',
        subjects: [...otherCampaignRests, ...nimRests]
      })
    ).rejects.toThrow('Character not found: pc_1');
    expect(progression.listBySession(other.sessionId)).toEqual([]);
    expect(combatState.getRestState('rest_1')).toBeNull();
  });

  it('lets a session take the id of its own travel or rest again', async () => {
    const { execute, session } = await openCombat();

    await execute(session, {
      kind: 'set_travel_pace',
      travelStateId: 'travel_1',
      paceId: 'steady'
    });
    await execute(session, {
      kind: 'set_travel_pace',
      travelStateId: 'travel_2',
      paceId: 'steady'
    });
    await execute(session, {
      kind: 'start_rest',
      restStateId: 'rest_1',
      restKindId: 'breather',
      subjects: nimRests
    });
    await execute(session, {
      kind: 'complete_rest',
      restStateId: 'rest_1',
      elapsed: { unit: 'minute', amount: 10 },
      interrupted: false
    });

    await expect(
      execute(session, { kind: 'set_travel_pace', travelStateId: 'travel_1', paceId: 'cautious' })
    ).resolves.toMatchObject({ cadence: { activeTravel: { paceId: 'cautious' } } });
    await expect(
      execute(session, {
        kind: 'start_rest',
        restStateId: 'rest_1',
        restKindId: 'breather',
        subjects: nimRests
      })
    ).resolves.toMatchObject({
      cadence: { activeRest: { restKindId: 'breather', status: 'in_progress' } }
    });
  });

  it('rejects completing a rest when a stored record of the session no longer matches its kind', async () => {
    const { execute, session, db, progression, recoveryService } = await openCombat();
    const [record] = recordRestStarted(progression, session, 'breather');

    db.prepare('UPDATE progression_records SET payload_json = ? WHERE id = ?').run(
      JSON.stringify({ restStateId: 'rest_1', restKindId: 'breather', subjects: 'pc_1' }),
      defined(record, 'rest_started record').id
    );

    await expect(
      execute(session, {
        kind: 'complete_rest',
        restStateId: 'rest_1',
        elapsed: {
          unit: 'minute',
          amount: 10
        },
        interrupted: false
      })
    ).rejects.toThrow(/Stored progression record .+ does not match its kind[\s\S]*subjects/);
    expect(recoveryService.applyRecovery).not.toHaveBeenCalled();
  });

  it('rejects combat turn mutations for combatants outside the encounter roster', async () => {
    const { execute, session } = await openCombat();

    await expect(
      execute(session, {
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

    await execute(session, {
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
      execute(session, {
        kind: 'start_combat_turn',
        encounterId: 'enc_1',
        combatantId: 'ghost',
        turnNumber: 2
      })
    ).rejects.toThrow(/Encounter combatant not found: ghost/);
  });
});
