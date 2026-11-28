import { CommandBus, CqrsModule, QueryBus } from '@nestjs/cqrs';
import { Test, type TestingModule } from '@nestjs/testing';
import { afterEach, describe, it, vi } from 'vitest';
import { defined, expect } from '@storywarden/shared/testing';
import type { SessionContext } from '@storywarden/shared/domain';
import { createToolRegistry } from '@storywarden/core/mcp';
import { AddCombatantCommand } from '../../application/commands/add-combatant.command';
import { AdvanceRoundCommand } from '../../application/commands/advance-round.command';
import { AdvanceTimeCommand } from '../../application/commands/advance-time.command';
import { CompleteRestCommand } from '../../application/commands/complete-rest.command';
import { ConsumeActionSlotCommand } from '../../application/commands/consume-action-slot.command';
import { EndCombatCommand } from '../../application/commands/end-combat.command';
import { EndCombatTurnCommand } from '../../application/commands/end-combat-turn.command';
import { InterruptRestCommand } from '../../application/commands/interrupt-rest.command';
import { RemoveCombatantCommand } from '../../application/commands/remove-combatant.command';
import { SetInitiativeOrderCommand } from '../../application/commands/set-initiative-order.command';
import { SetTravelPaceCommand } from '../../application/commands/set-travel-pace.command';
import { StartCombatCommand } from '../../application/commands/start-combat.command';
import { StartCombatTurnCommand } from '../../application/commands/start-combat-turn.command';
import { StartRestCommand } from '../../application/commands/start-rest.command';
import { GetCombatStateQuery } from '../../application/queries/get-combat-state.query';
import type { CombatMutationResult } from '../../domain/combat.types';
import type { CombatSnapshotReadModel } from '../../domain/read-models/combat-snapshot.read-model';
import { CombatTools } from './combat.tools';

const emptySnapshot: CombatSnapshotReadModel = {
  activeEncounter: null,
  activeTravel: null,
  activeRest: null,
  elapsed: [],
  counters: []
};

const committedResult: CombatMutationResult = {
  ok: true,
  cadence: emptySnapshot,
  committedRecords: [{ id: 'rec_1', kind: 'time_advanced', scopeType: 'session', scopeId: 's' }],
  derivedContexts: []
};

/** The session the tools serve: a campaign pinned to `example-fantasy@0.2.0`, in a turn. */
const session: SessionContext = {
  campaignId: 'campaign_1',
  system: { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' },
  sessionId: 'session_1',
  turn: { turnId: 'turn_1', policyVersionId: 1 }
};

const openModules: TestingModule[] = [];

afterEach(async () => {
  await Promise.all(openModules.splice(0).map((moduleRef) => moduleRef.close()));
});

/** The tools on real buses whose dispatches are canned, so no command runs. */
async function setup() {
  const moduleRef = await Test.createTestingModule({
    imports: [CqrsModule.forRoot()],
    providers: [CombatTools]
  }).compile();
  openModules.push(moduleRef);

  const execute = vi.spyOn(moduleRef.get(CommandBus), 'execute').mockResolvedValue(committedResult);
  const query = vi.spyOn(moduleRef.get(QueryBus), 'execute').mockResolvedValue(emptySnapshot);
  const registry = createToolRegistry([moduleRef.get(CombatTools)], {
    turnContextAvailable: true
  }).forSession(session);

  return { execute, query, registry };
}

function lastCommand(execute: Awaited<ReturnType<typeof setup>>['execute']) {
  return defined(execute.mock.calls.at(-1), 'dispatched command')[0];
}

describe('cadence tools', () => {
  it('registers its tools in declaration order', async () => {
    expect((await setup()).registry.tools.map((tool) => tool.name)).toEqual([
      'get_cadence_state',
      'start_combat',
      'end_combat',
      'add_combatant',
      'remove_combatant',
      'set_initiative_order',
      'advance_round',
      'start_combat_turn',
      'end_combat_turn',
      'consume_action_slot',
      'advance_time',
      'set_travel_pace',
      'start_rest',
      'complete_rest',
      'interrupt_rest'
    ]);
  });

  it('returns the projected cadence state', async () => {
    const { registry, query } = await setup();

    await expect(registry.execute('get_cadence_state', {})).resolves.toEqual(emptySnapshot);
    expect(query).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(new GetCombatStateQuery(session));
  });

  it('routes each cadence tool to one command, in the session of its call', async () => {
    const { registry, execute } = await setup();
    const nim = {
      combatantId: 'pc-1',
      displayName: 'Nim',
      subject: { kind: 'character', id: 'pc-1' },
      sideKey: 'party'
    } as const;
    const wolf = {
      encounterId: 'enc_1',
      combatantId: 'wolf_1',
      displayName: 'Wolf',
      subject: { kind: 'encounter_entity', id: 'wolf_1' }
    } as const;
    const turn = { encounterId: 'enc_1', combatantId: 'pc-1', turnNumber: 1 };
    const rest = {
      restStateId: 'rest_1',
      restKindId: 'breather',
      subjects: [{ kind: 'character' as const, id: 'pc-1' }]
    };
    const completion = {
      restStateId: 'rest_1',
      elapsed: { unit: 'minute', amount: 10 },
      interrupted: false
    };
    const startCombat = {
      encounterId: 'enc_1',
      counterKey: 'round',
      combatants: [nim],
      initiativeOrder: [{ combatantId: 'pc-1', rank: 1, score: 17, tieBreaker: 2 }],
      activeCombatantId: 'pc-1'
    };
    const calls: Array<[string, Record<string, unknown>, unknown]> = [
      ['start_combat', startCombat, new StartCombatCommand(session, startCombat)],
      [
        'end_combat',
        { encounterId: 'enc_1' },
        new EndCombatCommand(session, { encounterId: 'enc_1' })
      ],
      ['add_combatant', wolf, new AddCombatantCommand(session, wolf)],
      [
        'remove_combatant',
        { encounterId: 'enc_1', combatantId: 'wolf_1' },
        new RemoveCombatantCommand(session, { encounterId: 'enc_1', combatantId: 'wolf_1' })
      ],
      [
        'set_initiative_order',
        { encounterId: 'enc_1', order: [{ combatantId: 'pc-1', rank: 1 }] },
        new SetInitiativeOrderCommand(session, {
          encounterId: 'enc_1',
          order: [{ combatantId: 'pc-1', rank: 1 }]
        })
      ],
      [
        'advance_round',
        { encounterId: 'enc_1', counterKey: 'round', amount: 1 },
        new AdvanceRoundCommand(session, { encounterId: 'enc_1', counterKey: 'round', amount: 1 })
      ],
      ['start_combat_turn', turn, new StartCombatTurnCommand(session, turn)],
      ['end_combat_turn', turn, new EndCombatTurnCommand(session, turn)],
      [
        'consume_action_slot',
        { encounterId: 'enc_1', combatantId: 'pc-1', slotKey: 'main' },
        new ConsumeActionSlotCommand(session, {
          encounterId: 'enc_1',
          combatantId: 'pc-1',
          slotKey: 'main'
        })
      ],
      [
        'advance_time',
        { unit: 'minute', amount: 10 },
        new AdvanceTimeCommand(session, { unit: 'minute', amount: 10 })
      ],
      [
        'set_travel_pace',
        { travelStateId: 'travel_1', paceId: 'steady' },
        new SetTravelPaceCommand(session, { travelStateId: 'travel_1', paceId: 'steady' })
      ],
      ['start_rest', rest, new StartRestCommand(session, rest)],
      ['complete_rest', completion, new CompleteRestCommand(session, completion)],
      [
        'interrupt_rest',
        { restStateId: 'rest_1' },
        new InterruptRestCommand(session, { restStateId: 'rest_1' })
      ]
    ];

    for (const [name, input, command] of calls) {
      await expect(registry.execute(name, input)).resolves.toMatchObject({ ok: true });
      expect(lastCommand(execute)).toStrictEqual(command);
    }
    expect(execute).toHaveBeenCalledTimes(calls.length);
  });

  it('trims combatant ids before building the command', async () => {
    const { registry, execute } = await setup();

    await registry.execute('remove_combatant', { encounterId: ' enc_1 ', combatantId: ' pc-1 ' });

    expect(lastCommand(execute)).toStrictEqual(
      new RemoveCombatantCommand(session, { encounterId: 'enc_1', combatantId: 'pc-1' })
    );
  });

  it('omits absent optional ids from the request', async () => {
    const { registry, execute } = await setup();

    await registry.execute('set_travel_pace', { paceId: 'steady' });
    expect(lastCommand(execute)).toStrictEqual(
      new SetTravelPaceCommand(session, { paceId: 'steady' })
    );

    await registry.execute('start_rest', {
      restKindId: 'breather',
      subjects: [{ kind: 'character', id: 'pc-1' }]
    });
    expect(lastCommand(execute)).toStrictEqual(
      new StartRestCommand(session, {
        restKindId: 'breather',
        subjects: [{ kind: 'character', id: 'pc-1' }]
      })
    );

    await registry.execute('start_combat', {
      counterKey: 'round',
      combatants: [
        { combatantId: 'pc-1', displayName: 'Nim', subject: { kind: 'character', id: 'pc-1' } }
      ],
      initiativeOrder: [{ combatantId: 'pc-1', rank: 1 }],
      activeCombatantId: 'pc-1'
    });
    expect(lastCommand(execute)).toStrictEqual(
      new StartCombatCommand(session, {
        counterKey: 'round',
        combatants: [
          { combatantId: 'pc-1', displayName: 'Nim', subject: { kind: 'character', id: 'pc-1' } }
        ],
        initiativeOrder: [{ combatantId: 'pc-1', rank: 1 }],
        activeCombatantId: 'pc-1'
      })
    );
  });

  it('start_rest accepts character subjects only', async () => {
    const { registry, execute } = await setup();

    await expect(
      registry.execute('start_rest', {
        restKindId: 'breather',
        subjects: [{ kind: 'encounter_entity', id: 'npc-1' }]
      })
    ).rejects.toThrow(/^Input validation error: Invalid arguments for tool start_rest: /);
    await expect(
      registry.execute('start_rest', { restKindId: 'breather', subjects: [] })
    ).rejects.toThrow(/^Input validation error: Invalid arguments for tool start_rest: /);
    expect(execute).not.toHaveBeenCalled();
  });

  it('rejects malformed cadence input before dispatching a command', async () => {
    const { registry, execute } = await setup();
    const invalidCalls: Array<[string, Record<string, unknown>]> = [
      ['end_combat', { encounterId: '   ' }],
      ['advance_round', { encounterId: 'enc_1', counterKey: 'round', amount: 0 }],
      ['start_combat_turn', { encounterId: 'enc_1', combatantId: 'pc-1', turnNumber: 0 }],
      ['set_initiative_order', { encounterId: 'enc_1', order: [{ combatantId: 'pc-1', rank: 0 }] }],
      ['complete_rest', { restStateId: 'rest_1', elapsed: { unit: 'minute', amount: 10 } }]
    ];

    for (const [name, input] of invalidCalls) {
      await expect(registry.execute(name, input)).rejects.toThrow(
        new RegExp(`^Input validation error: Invalid arguments for tool ${name}: `)
      );
    }

    expect(execute).not.toHaveBeenCalled();
  });
});
