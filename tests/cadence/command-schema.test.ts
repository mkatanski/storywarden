import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import * as cadenceTypes from '../../src/cadence/types.js';
import type { CadenceCommand } from '../../src/cadence/types.js';

function getCadenceCommandSchema(): z.ZodType<CadenceCommand> {
  const schema = (cadenceTypes as Record<string, unknown>).cadenceCommandSchema;

  expect(schema).toBeDefined();

  return schema as z.ZodType<CadenceCommand>;
}

describe('cadenceCommandSchema', () => {
  it('exports a shared cadence command schema', () => {
    expect((cadenceTypes as Record<string, unknown>).cadenceCommandSchema).toBeDefined();
  });

  it.each<CadenceCommand>([
    {
      kind: 'start_combat',
      counterKey: 'round',
      combatants: [
        {
          combatantId: 'pc-1',
          displayName: 'Nim',
          characterId: 'char-1',
          sideKey: 'party'
        }
      ],
      initiativeOrder: [
        {
          combatantId: 'pc-1',
          rank: 1,
          score: 14,
          tieBreaker: 2
        }
      ],
      activeCombatantId: 'pc-1'
    },
    {
      kind: 'end_combat',
      encounterId: 'enc-1'
    },
    {
      kind: 'add_combatant',
      encounterId: 'enc-1',
      combatantId: 'npc-1',
      displayName: 'Goblin',
      characterId: 'char-2',
      sideKey: 'foes'
    },
    {
      kind: 'remove_combatant',
      encounterId: 'enc-1',
      combatantId: 'npc-1'
    },
    {
      kind: 'set_initiative_order',
      encounterId: 'enc-1',
      order: [
        {
          combatantId: 'pc-1',
          rank: 1,
          score: 14
        }
      ]
    },
    {
      kind: 'advance_round',
      encounterId: 'enc-1',
      counterKey: 'round',
      amount: 1
    },
    {
      kind: 'start_combat_turn',
      encounterId: 'enc-1',
      combatantId: 'pc-1',
      turnNumber: 1
    },
    {
      kind: 'end_combat_turn',
      encounterId: 'enc-1',
      combatantId: 'pc-1',
      turnNumber: 1
    },
    {
      kind: 'consume_action_slot',
      encounterId: 'enc-1',
      combatantId: 'pc-1',
      slotKey: 'main'
    },
    {
      kind: 'advance_time',
      unit: 'minute',
      amount: 10
    },
    {
      kind: 'set_travel_pace',
      travelStateId: 'travel-1',
      paceId: 'steady'
    },
    {
      kind: 'start_rest',
      restStateId: 'rest-1',
      restKindId: 'breather',
      characterIds: ['char-1', 'char-2']
    },
    {
      kind: 'complete_rest',
      restStateId: 'rest-1',
      elapsed: {
        unit: 'hour',
        amount: 8
      },
      interrupted: false
    },
    {
      kind: 'interrupt_rest',
      restStateId: 'rest-1'
    }
  ])('parses %s commands', (command) => {
    const parsed = getCadenceCommandSchema().parse(command);
    const typedCommand: CadenceCommand = parsed;

    expect(typedCommand).toEqual(command);
  });

  it.each([
    {
      kind: 'advance_time',
      unit: 'minute',
      amount: 10,
      extra: true
    },
    {
      kind: 'start_combat',
      counterKey: 'round',
      combatants: [
        {
          combatantId: 'pc-1',
          displayName: 'Nim'
        }
      ],
      initiativeOrder: 'not-an-array',
      activeCombatantId: 'pc-1'
    },
    {
      kind: 'advance_round',
      encounterId: 'enc-1',
      counterKey: 'round',
      amount: '1'
    },
    {
      kind: 'set_initiative_order',
      encounterId: 'enc-1',
      order: [
        {
          combatantId: 'pc-1'
        }
      ]
    },
    {
      kind: 'start_rest',
      restKindId: 'breather',
      characterIds: 'char-1'
    },
    {
      kind: 'complete_rest',
      restStateId: 'rest-1',
      elapsed: {
        unit: 'hour'
      },
      interrupted: false
    },
    {
      kind: 'unknown'
    }
  ])('rejects malformed command shapes: %j', (command) => {
    expect(() => getCadenceCommandSchema().parse(command)).toThrow();
  });
});
