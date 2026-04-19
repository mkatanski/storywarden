import { beforeEach, describe, expect, it, vi } from 'vitest';

const mcpHarness = vi.hoisted(() => {
  const tools = new Map<
    string,
    {
      config: Record<string, unknown>;
      handler: (input: Record<string, unknown>) => Promise<unknown>;
    }
  >();
  const execute = vi.fn();
  const registerTool = vi.fn(
    (
      name: string,
      config: Record<string, unknown>,
      handler: (input: Record<string, unknown>) => Promise<unknown>
    ) => {
      tools.set(name, { config, handler });
    }
  );
  const connect = vi.fn().mockResolvedValue(undefined);
  const McpServer = vi.fn().mockImplementation(() => ({
    registerTool: registerTool,
    connect
  }));
  const StdioServerTransport = vi.fn().mockImplementation(() => ({}));

  return {
    connect,
    execute,
    McpServer,
    registerTool,
    StdioServerTransport,
    tools
  };
});

vi.mock('@modelcontextprotocol/sdk/server/mcp.js', () => ({
  McpServer: mcpHarness.McpServer
}));

vi.mock('@modelcontextprotocol/sdk/server/stdio.js', () => ({
  StdioServerTransport: mcpHarness.StdioServerTransport
}));

vi.mock('../../src/engine/persistent-tool-registry.js', () => ({
  createPersistentToolRegistry: vi.fn(() => ({
    execute: mcpHarness.execute
  }))
}));

import { createPersistentToolRegistry } from '../../src/engine/persistent-tool-registry.js';
import {
  resolutionResultSchema,
  runtimeEffectStateSchema,
  runtimeResourceStateSchema,
  runtimeStateEnvelopeSchema,
  startMcpServer
} from '../../src/mcp/server.js';
import type { CadenceSnapshot } from '../../src/cadence/types.js';

const runtimeToolNames = [
  'get_character_runtime_state',
  'spend_resource',
  'restore_resource',
  'set_resource_value',
  'apply_effect',
  'remove_effect',
  'evaluate_effect_expiry',
  'expire_effects',
  'apply_recovery',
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
] as const;

function createCadenceSnapshot(): CadenceSnapshot {
  return {
    activeEncounter: null,
    activeTravel: null,
    activeRest: null,
    elapsed: [],
    counters: []
  };
}

function createCadenceMutationResult(input: {
  id: string;
  kind: string;
  scopeType: 'session' | 'encounter' | 'combatant' | 'character';
  scopeId: string;
  cadence?: ReturnType<typeof createCadenceSnapshot>;
  derivedContexts?: Array<Record<string, unknown>>;
}) {
  return {
    ok: true as const,
    cadence: input.cadence ?? createCadenceSnapshot(),
    committedRecords: [
      {
        id: input.id,
        kind: input.kind,
        scopeType: input.scopeType,
        scopeId: input.scopeId
      }
    ],
    derivedContexts: input.derivedContexts ?? []
  };
}

describe('mcp server schemas', () => {
  it('accepts Epic 3 roll envelopes with 2d20 notation and dropped rolls', () => {
    const parsed = resolutionResultSchema.parse({
      kind: 'check',
      profileId: 'stealth',
      sourceOfResolution: 'rolled',
      rollVisibility: 'public',
      classification: 'success',
      appliedRollMode: 'advantage',
      actorCharacterId: 'pc-1',
      rolls: [
        {
          notation: '2d20',
          seed: 7,
          rolls: [13, 12],
          kept: [13],
          dropped: [12],
          modifier: 5,
          total: 18,
          naturalD20: 13
        }
      ],
      modifiers: [
        {
          label: 'Stealth total',
          value: 5,
          source: 'derived_cache'
        }
      ],
      total: 18,
      target: {
        kind: 'dc',
        value: 18,
        visibility: 'public'
      },
      specialFlags: []
    });

    expect(parsed.rolls[0]).toMatchObject({
      notation: '2d20',
      dropped: [12]
    });
  });

  it('accepts runtime resource and effect state envelopes', () => {
    expect(
      runtimeResourceStateSchema.parse({
        characterId: 'pc-1',
        resourceId: 'stamina',
        currentValue: 4,
        maxValue: 6,
        visibility: 'gm_hidden'
      })
    ).toEqual({
      characterId: 'pc-1',
      resourceId: 'stamina',
      currentValue: 4,
      maxValue: 6,
      visibility: 'gm_hidden'
    });

    expect(
      runtimeEffectStateSchema.parse({
        id: 'fx-1',
        characterId: 'pc-1',
        effectId: 'watchful_focus',
        status: 'active',
        visibility: 'public',
        durationJson: '{"kind":"step_count","counter":"round","remaining":10}',
        stateJson: '{"source":"test"}'
      })
    ).toEqual({
      id: 'fx-1',
      characterId: 'pc-1',
      effectId: 'watchful_focus',
      status: 'active',
      visibility: 'public',
      durationJson: '{"kind":"step_count","counter":"round","remaining":10}',
      stateJson: '{"source":"test"}'
    });

    expect(
      runtimeStateEnvelopeSchema.parse({
        characterId: 'pc-1',
        resources: [],
        effects: []
      })
    ).toEqual({
      characterId: 'pc-1',
      resources: [],
      effects: []
    });
  });
});

describe('startMcpServer runtime tools', () => {
  beforeEach(() => {
    mcpHarness.tools.clear();
    mcpHarness.execute.mockReset();
    mcpHarness.registerTool.mockClear();
    mcpHarness.connect.mockClear();
    mcpHarness.McpServer.mockClear();
    mcpHarness.StdioServerTransport.mockClear();
  });

  it('registers the runtime tools and returns buildReply envelopes for representative outputs', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const options = {
      campaignId: 'campaign-1',
      dataFile: '/tmp/codex-dm.sqlite',
      systemsRoot: '/tmp/systems',
      systemId: 'example-fantasy',
      systemVersion: '0.2.0',
      sessionId: 'session-1'
    };
    const outputs = new Map<string, unknown>([
      [
        'get_character_runtime_state',
        {
          characterId: 'pc-1',
          resources: [
            {
              characterId: 'pc-1',
              resourceId: 'stamina',
              currentValue: 4,
              maxValue: 6,
              visibility: 'public'
            }
          ],
          effects: [
            {
              id: 'fx-1',
              characterId: 'pc-1',
              effectId: 'watchful_focus',
              status: 'active',
              visibility: 'public',
              exclusiveSlotKey: 'focus',
              durationJson: '{"kind":"step_count","counter":"round","remaining":10}',
              stateJson: '{"source":"test"}'
            }
          ]
        }
      ],
      [
        'spend_resource',
        {
          characterId: 'pc-1',
          resourceId: 'stamina',
          changeKind: 'spent',
          before: { currentValue: 6, maxValue: 6 },
          after: { currentValue: 4, maxValue: 6 },
          reasonCode: 'ability_used',
          visibility: 'public'
        }
      ],
      [
        'restore_resource',
        {
          characterId: 'pc-1',
          resourceId: 'stamina',
          changeKind: 'restored',
          before: { currentValue: 4, maxValue: 6 },
          after: { currentValue: 5, maxValue: 6 },
          reasonCode: 'catch_breath',
          visibility: 'public'
        }
      ],
      [
        'set_resource_value',
        {
          characterId: 'pc-1',
          resourceId: 'stamina',
          changeKind: 'set',
          before: { currentValue: 5, maxValue: 6 },
          after: { currentValue: 3, maxValue: 6 },
          reasonCode: 'gm_adjustment',
          visibility: 'gm_hidden'
        }
      ],
      [
        'apply_effect',
        {
          effectStateId: 'fx-2',
          effectId: 'watchful_focus',
          characterId: 'pc-1',
          changeKind: 'applied',
          status: 'active',
          reasonCode: 'ability_used',
          visibility: 'public',
          supersededEffectStateId: 'fx-1'
        }
      ],
      [
        'remove_effect',
        {
          effectStateId: 'fx-2',
          effectId: 'watchful_focus',
          characterId: 'pc-1',
          changeKind: 'removed',
          reasonCode: 'effect_removed',
          visibility: 'public'
        }
      ],
      [
        'evaluate_effect_expiry',
        {
          expiringEffectIds: ['fx-2'],
          durationUpdates: [
            {
              effectStateId: 'fx-3',
              duration: {
                kind: 'step_count',
                counter: 'round',
                remaining: 2
              }
            }
          ]
        }
      ],
      [
        'expire_effects',
        {
          expiredEffectIds: ['fx-2'],
          durationUpdates: [],
          reasonCode: 'duration_elapsed'
        }
      ],
      [
        'apply_recovery',
        {
          characterId: 'pc-1',
          recoveryId: 'breather',
          reasonCode: 'short_rest',
          resourceChanges: [
            {
              characterId: 'pc-1',
              resourceId: 'stamina',
              changeKind: 'restored',
              before: { currentValue: 3, maxValue: 6 },
              after: { currentValue: 6, maxValue: 6 },
              reasonCode: 'short_rest',
              visibility: 'public'
            }
          ],
          effectChanges: []
        }
      ],
      ['get_cadence_state', createCadenceSnapshot()],
      [
        'start_combat',
        createCadenceMutationResult({
          id: 'rec_1',
          kind: 'combat_started',
          scopeType: 'encounter',
          scopeId: 'enc_1',
          cadence: {
            activeEncounter: {
              encounterId: 'enc_1',
              activeCombatantId: 'pc-1',
              activeTurnNumber: 1,
              primaryCounter: {
                counterKey: 'round',
                value: 1
              },
              combatants: [],
              activeCombatantSlots: []
            },
            activeTravel: null,
            activeRest: null,
            elapsed: [],
            counters: []
          }
        })
      ],
      [
        'end_combat',
        createCadenceMutationResult({
          id: 'rec_2',
          kind: 'combat_ended',
          scopeType: 'encounter',
          scopeId: 'enc_1'
        })
      ],
      [
        'add_combatant',
        createCadenceMutationResult({
          id: 'rec_3',
          kind: 'combatant_added',
          scopeType: 'encounter',
          scopeId: 'enc_1'
        })
      ],
      [
        'remove_combatant',
        createCadenceMutationResult({
          id: 'rec_4',
          kind: 'combatant_removed',
          scopeType: 'encounter',
          scopeId: 'enc_1'
        })
      ],
      [
        'set_initiative_order',
        createCadenceMutationResult({
          id: 'rec_5',
          kind: 'initiative_order_set',
          scopeType: 'encounter',
          scopeId: 'enc_1'
        })
      ],
      [
        'advance_round',
        createCadenceMutationResult({
          id: 'rec_6',
          kind: 'round_advanced',
          scopeType: 'encounter',
          scopeId: 'enc_1'
        })
      ],
      [
        'start_combat_turn',
        createCadenceMutationResult({
          id: 'rec_7',
          kind: 'turn_started',
          scopeType: 'encounter',
          scopeId: 'enc_1'
        })
      ],
      [
        'end_combat_turn',
        createCadenceMutationResult({
          id: 'rec_8',
          kind: 'turn_ended',
          scopeType: 'encounter',
          scopeId: 'enc_1'
        })
      ],
      [
        'consume_action_slot',
        createCadenceMutationResult({
          id: 'rec_9',
          kind: 'action_slot_consumed',
          scopeType: 'combatant',
          scopeId: 'pc-1'
        })
      ],
      [
        'advance_time',
        createCadenceMutationResult({
          id: 'rec_10',
          kind: 'time_advanced',
          scopeType: 'session',
          scopeId: 'session-1',
          cadence: {
            activeEncounter: null,
            activeTravel: null,
            activeRest: null,
            elapsed: [
              {
                scopeType: 'session',
                scopeId: 'session-1',
                unit: 'minute',
                totalAmount: 10
              }
            ],
            counters: []
          }
        })
      ],
      [
        'set_travel_pace',
        createCadenceMutationResult({
          id: 'rec_11',
          kind: 'travel_pace_set',
          scopeType: 'session',
          scopeId: 'session-1',
          cadence: {
            activeEncounter: null,
            activeTravel: {
              paceId: 'steady'
            },
            activeRest: null,
            elapsed: [],
            counters: []
          }
        })
      ],
      [
        'start_rest',
        createCadenceMutationResult({
          id: 'rec_12',
          kind: 'rest_started',
          scopeType: 'session',
          scopeId: 'session-1',
          cadence: {
            activeEncounter: null,
            activeTravel: null,
            activeRest: {
              restKindId: 'breather',
              status: 'in_progress'
            },
            elapsed: [],
            counters: []
          }
        })
      ],
      [
        'complete_rest',
        createCadenceMutationResult({
          id: 'rec_13',
          kind: 'rest_completed',
          scopeType: 'session',
          scopeId: 'session-1',
          derivedContexts: [{ kind: 'recovery_completed', recoveryId: 'breather' }]
        })
      ],
      [
        'interrupt_rest',
        createCadenceMutationResult({
          id: 'rec_14',
          kind: 'rest_interrupted',
          scopeType: 'session',
          scopeId: 'session-1'
        })
      ]
    ]);
    const toolInputs = new Map<string, Record<string, unknown>>([
      ['get_character_runtime_state', { characterId: 'pc-1' }],
      [
        'spend_resource',
        {
          characterId: 'pc-1',
          resourceId: 'stamina',
          amount: 2,
          reasonCode: 'ability_used'
        }
      ],
      [
        'restore_resource',
        {
          characterId: 'pc-1',
          resourceId: 'stamina',
          amount: 1,
          reasonCode: 'catch_breath'
        }
      ],
      [
        'set_resource_value',
        {
          characterId: 'pc-1',
          resourceId: 'stamina',
          value: 3,
          reasonCode: 'gm_adjustment'
        }
      ],
      [
        'apply_effect',
        {
          characterId: 'pc-1',
          effectId: 'watchful_focus',
          reasonCode: 'ability_used',
          state: { source: 'test' }
        }
      ],
      [
        'remove_effect',
        {
          effectStateId: 'fx-2',
          reasonCode: 'effect_removed'
        }
      ],
      [
        'evaluate_effect_expiry',
        {
          characterId: 'pc-1',
          context: {
            kind: 'step_advanced',
            counter: 'round',
            amount: 1
          }
        }
      ],
      [
        'expire_effects',
        {
          effectStateIds: ['fx-2'],
          durationUpdates: [],
          reasonCode: 'duration_elapsed'
        }
      ],
      [
        'apply_recovery',
        {
          characterId: 'pc-1',
          recoveryId: 'breather',
          context: {
            elapsed: {
              unit: 'minute',
              amount: 10
            },
            interrupted: false
          },
          reasonCode: 'short_rest'
        }
      ],
      ['get_cadence_state', {}],
      [
        'start_combat',
        {
          encounterId: 'enc_1',
          counterKey: 'round',
          combatants: [
            {
              combatantId: 'pc-1',
              characterId: 'pc-1',
              displayName: 'Nim',
              sideKey: 'party'
            }
          ],
          initiativeOrder: [
            {
              combatantId: 'pc-1',
              rank: 1,
              score: 14
            }
          ],
          activeCombatantId: 'pc-1'
        }
      ],
      ['end_combat', { encounterId: 'enc_1' }],
      [
        'add_combatant',
        {
          encounterId: 'enc_1',
          combatantId: 'pc-2',
          displayName: 'Mira',
          characterId: 'pc-2',
          sideKey: 'party'
        }
      ],
      ['remove_combatant', { encounterId: 'enc_1', combatantId: 'pc-2' }],
      [
        'set_initiative_order',
        {
          encounterId: 'enc_1',
          order: [
            {
              combatantId: 'pc-1',
              rank: 1,
              score: 14
            }
          ]
        }
      ],
      ['advance_round', { encounterId: 'enc_1', counterKey: 'round', amount: 1 }],
      ['start_combat_turn', { encounterId: 'enc_1', combatantId: 'pc-1', turnNumber: 1 }],
      ['end_combat_turn', { encounterId: 'enc_1', combatantId: 'pc-1', turnNumber: 1 }],
      ['consume_action_slot', { encounterId: 'enc_1', combatantId: 'pc-1', slotKey: 'main' }],
      ['advance_time', { unit: 'minute', amount: 10 }],
      ['set_travel_pace', { travelStateId: 'travel_1', paceId: 'steady' }],
      ['start_rest', { restStateId: 'rest_1', restKindId: 'breather', characterIds: ['pc-1'] }],
      [
        'complete_rest',
        {
          restStateId: 'rest_1',
          elapsed: {
            unit: 'minute',
            amount: 10
          },
          interrupted: false
        }
      ],
      ['interrupt_rest', { restStateId: 'rest_1' }]
    ]);

    mcpHarness.execute.mockImplementation(async (name: string) => outputs.get(name));

    try {
      await startMcpServer(options);
    } finally {
      consoleErrorSpy.mockRestore();
    }

    expect(vi.mocked(createPersistentToolRegistry)).toHaveBeenCalledWith(options);
    expect(mcpHarness.connect).toHaveBeenCalledTimes(1);
    expect(mcpHarness.StdioServerTransport).toHaveBeenCalledTimes(1);
    expect(
      [...mcpHarness.tools.keys()].filter((toolName): toolName is (typeof runtimeToolNames)[number] =>
        runtimeToolNames.includes(toolName as (typeof runtimeToolNames)[number])
      )
    ).toEqual(runtimeToolNames);

    for (const toolName of runtimeToolNames) {
      const registeredTool = mcpHarness.tools.get(toolName);

      expect(registeredTool, `missing tool ${toolName}`).toBeDefined();

      const reply = await registeredTool!.handler(toolInputs.get(toolName) ?? {});
      const output = outputs.get(toolName);

      expect(mcpHarness.execute).toHaveBeenCalledWith(
        toolName,
        toolInputs.get(toolName) ?? {}
      );
      expect(reply).toEqual({
        content: [{ type: 'text', text: JSON.stringify(output) }],
        structuredContent: output
      });
    }
  });
});
