import { describe, it, vi } from 'vitest';
import { defined, expect } from '@storywarden/shared/testing';
import type {
  CombatCommand,
  CombatMutationResult,
  CombatSnapshot
} from '../../domain/combat.types';
import type { SessionContext } from '@storywarden/shared/domain';
import { seedCombatService } from '../../testing/combat-service-fixture';
import { CombatTools } from './combat.tools';
import { createToolRegistry } from '@storywarden/core/mcp';

const emptySnapshot: CombatSnapshot = {
  activeEncounter: null,
  activeTravel: null,
  activeRest: null,
  elapsed: [],
  counters: []
};

/** The session the tools serve: a campaign pinned to `example-fantasy@0.2.0`, in a turn. */
const session: SessionContext = {
  campaignId: 'campaign_1',
  system: { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' },
  sessionId: 'session_1',
  turn: { turnId: 'turn_1', policyVersionId: 1 }
};

/** A real combat service whose commands and state reads are canned, so no command commits. */
function setup() {
  const { service } = seedCombatService();
  const execute = vi
    .spyOn(service, 'execute')
    .mockImplementation(
      (_session: SessionContext, command: CombatCommand): Promise<CombatMutationResult> =>
        Promise.resolve({
          ok: true,
          cadence: emptySnapshot,
          committedRecords: [
            { id: 'rec_1', kind: 'time_advanced', scopeType: 'session', scopeId: command.kind }
          ],
          derivedContexts: []
        })
    );
  const getCombatState = vi.spyOn(service, 'getCombatState').mockReturnValue(emptySnapshot);
  const registry = createToolRegistry([new CombatTools(service)], {
    turnContextAvailable: true
  }).forSession(session);

  return { execute, getCombatState, registry };
}

function lastCommand(execute: ReturnType<typeof setup>['execute']) {
  return defined(execute.mock.calls.at(-1), 'cadence command')[1];
}

describe('cadence tools', () => {
  it('registers its tools in declaration order', () => {
    expect(setup().registry.tools.map((tool) => tool.name)).toEqual([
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
    const { registry, getCombatState } = setup();

    await expect(registry.execute('get_cadence_state', {})).resolves.toEqual(emptySnapshot);
    expect(getCombatState).toHaveBeenCalledTimes(1);
    expect(getCombatState).toHaveBeenCalledWith(session);
  });

  it('routes each cadence tool to one cadence command', async () => {
    const { registry, execute } = setup();
    const calls: Array<[string, Record<string, unknown>, CombatCommand]> = [
      [
        'start_combat',
        {
          encounterId: 'enc_1',
          counterKey: 'round',
          combatants: [
            {
              combatantId: 'pc-1',
              displayName: 'Nim',
              subject: { kind: 'character', id: 'pc-1' },
              sideKey: 'party'
            }
          ],
          initiativeOrder: [{ combatantId: 'pc-1', rank: 1, score: 17, tieBreaker: 2 }],
          activeCombatantId: 'pc-1'
        },
        {
          kind: 'start_combat',
          encounterId: 'enc_1',
          counterKey: 'round',
          combatants: [
            {
              combatantId: 'pc-1',
              displayName: 'Nim',
              subject: { kind: 'character', id: 'pc-1' },
              sideKey: 'party'
            }
          ],
          initiativeOrder: [{ combatantId: 'pc-1', rank: 1, score: 17, tieBreaker: 2 }],
          activeCombatantId: 'pc-1'
        }
      ],
      ['end_combat', { encounterId: 'enc_1' }, { kind: 'end_combat', encounterId: 'enc_1' }],
      [
        'add_combatant',
        {
          encounterId: 'enc_1',
          combatantId: 'wolf_1',
          displayName: 'Wolf',
          subject: { kind: 'encounter_entity', id: 'wolf_1' }
        },
        {
          kind: 'add_combatant',
          encounterId: 'enc_1',
          combatantId: 'wolf_1',
          displayName: 'Wolf',
          subject: { kind: 'encounter_entity', id: 'wolf_1' }
        }
      ],
      [
        'remove_combatant',
        { encounterId: 'enc_1', combatantId: 'wolf_1' },
        { kind: 'remove_combatant', encounterId: 'enc_1', combatantId: 'wolf_1' }
      ],
      [
        'set_initiative_order',
        { encounterId: 'enc_1', order: [{ combatantId: 'pc-1', rank: 1 }] },
        {
          kind: 'set_initiative_order',
          encounterId: 'enc_1',
          order: [{ combatantId: 'pc-1', rank: 1 }]
        }
      ],
      [
        'advance_round',
        { encounterId: 'enc_1', counterKey: 'round', amount: 1 },
        { kind: 'advance_round', encounterId: 'enc_1', counterKey: 'round', amount: 1 }
      ],
      [
        'start_combat_turn',
        { encounterId: 'enc_1', combatantId: 'pc-1', turnNumber: 1 },
        { kind: 'start_combat_turn', encounterId: 'enc_1', combatantId: 'pc-1', turnNumber: 1 }
      ],
      [
        'end_combat_turn',
        { encounterId: 'enc_1', combatantId: 'pc-1', turnNumber: 1 },
        { kind: 'end_combat_turn', encounterId: 'enc_1', combatantId: 'pc-1', turnNumber: 1 }
      ],
      [
        'consume_action_slot',
        { encounterId: 'enc_1', combatantId: 'pc-1', slotKey: 'main' },
        { kind: 'consume_action_slot', encounterId: 'enc_1', combatantId: 'pc-1', slotKey: 'main' }
      ],
      [
        'advance_time',
        { unit: 'minute', amount: 10 },
        { kind: 'advance_time', unit: 'minute', amount: 10 }
      ],
      [
        'set_travel_pace',
        { travelStateId: 'travel_1', paceId: 'steady' },
        { kind: 'set_travel_pace', travelStateId: 'travel_1', paceId: 'steady' }
      ],
      [
        'start_rest',
        {
          restStateId: 'rest_1',
          restKindId: 'breather',
          subjects: [{ kind: 'character', id: 'pc-1' }]
        },
        {
          kind: 'start_rest',
          restStateId: 'rest_1',
          restKindId: 'breather',
          subjects: [{ kind: 'character', id: 'pc-1' }]
        }
      ],
      [
        'complete_rest',
        { restStateId: 'rest_1', elapsed: { unit: 'minute', amount: 10 }, interrupted: false },
        {
          kind: 'complete_rest',
          restStateId: 'rest_1',
          elapsed: { unit: 'minute', amount: 10 },
          interrupted: false
        }
      ],
      [
        'interrupt_rest',
        { restStateId: 'rest_1' },
        { kind: 'interrupt_rest', restStateId: 'rest_1' }
      ]
    ];

    for (const [name, input, command] of calls) {
      await expect(registry.execute(name, input)).resolves.toMatchObject({ ok: true });
      expect(lastCommand(execute)).toStrictEqual(command);
    }
    // Every command runs in the session of its call.
    expect(execute.mock.calls.map(([callSession]) => callSession)).toEqual(
      calls.map(() => session)
    );
  });

  it('trims combatant ids before building the cadence command', async () => {
    const { registry, execute } = setup();

    await registry.execute('remove_combatant', { encounterId: ' enc_1 ', combatantId: ' pc-1 ' });

    expect(lastCommand(execute)).toStrictEqual({
      kind: 'remove_combatant',
      encounterId: 'enc_1',
      combatantId: 'pc-1'
    });
  });

  it('omits absent optional ids from the cadence command', async () => {
    const { registry, execute } = setup();

    await registry.execute('set_travel_pace', { paceId: 'steady' });
    expect(lastCommand(execute)).toStrictEqual({ kind: 'set_travel_pace', paceId: 'steady' });

    await registry.execute('start_rest', {
      restKindId: 'breather',
      subjects: [{ kind: 'character', id: 'pc-1' }]
    });
    expect(lastCommand(execute)).toStrictEqual({
      kind: 'start_rest',
      restKindId: 'breather',
      subjects: [{ kind: 'character', id: 'pc-1' }]
    });

    await registry.execute('start_combat', {
      counterKey: 'round',
      combatants: [
        { combatantId: 'pc-1', displayName: 'Nim', subject: { kind: 'character', id: 'pc-1' } }
      ],
      initiativeOrder: [{ combatantId: 'pc-1', rank: 1 }],
      activeCombatantId: 'pc-1'
    });
    expect(lastCommand(execute)).toStrictEqual({
      kind: 'start_combat',
      counterKey: 'round',
      combatants: [
        { combatantId: 'pc-1', displayName: 'Nim', subject: { kind: 'character', id: 'pc-1' } }
      ],
      initiativeOrder: [{ combatantId: 'pc-1', rank: 1 }],
      activeCombatantId: 'pc-1'
    });
  });

  it('start_rest accepts character subjects only', async () => {
    const { registry, execute } = setup();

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

  it('rejects malformed cadence input before calling the combat service', async () => {
    const { registry, execute } = setup();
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
