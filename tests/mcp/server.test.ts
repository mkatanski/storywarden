import { beforeEach, describe, it, vi } from 'vitest';
import { defined } from '../support/defined.js';
import { expect } from '../support/expect.js';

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
import { promiseTry } from '../../src/core/promise-try.js';

const runtimeToolNames = [
  'list_owned_items',
  'grant_owned_item',
  'set_owned_item_location',
  'list_power_state',
  'prepare_power',
  'unprepare_power',
  'get_character_runtime_state',
  'spend_resource',
  'restore_resource',
  'set_resource_value',
  'apply_effect',
  'remove_effect',
  'evaluate_effect_expiry',
  'expire_effects',
  'apply_recovery',
  'register_narrative_ref',
  'upsert_relationship_state',
  'record_narrative_consequence',
  'advance_narrative_thread',
  'promote_narrative_state',
  'resolve_narrative_state',
  'list_narrative_state',
  'record_narrative_influence',
  'get_cadence_state',
  'start_combat',
  'end_combat',
  'add_combatant',
  'remove_combatant',
  'instantiate_encounter_entity',
  'remove_encounter_entity',
  'set_initiative_order',
  'advance_round',
  'start_combat_turn',
  'end_combat_turn',
  'consume_action_slot',
  'advance_time',
  'set_travel_pace',
  'start_rest',
  'complete_rest',
  'interrupt_rest',
  'get_compendium_entry',
  'search_compendium',
  'get_related_compendium',
  'build_play_rules_bundle'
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
      actorSubject: { kind: 'character', id: 'pc-1' },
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
      systemsRoot: `${process.cwd()}/systems`,
      systemId: 'example-fantasy',
      systemVersion: '0.2.0',
      sessionId: 'session-1',
      turnContextFile: '/tmp/turn-context.json'
    };
    const outputs = new Map<string, unknown>([
      [
        'list_owned_items',
        {
          items: [
            {
              id: 'item-1',
              owner: { kind: 'character', id: 'pc-1' },
              itemRef: { kind: 'item', id: 'chain_mail' },
              quantity: 1,
              location: 'equipped',
              assignmentKey: 'armor',
              moduleState: {},
              createdAt: '2026-04-22 10:00:00',
              updatedAt: '2026-04-22 10:00:00'
            }
          ]
        }
      ],
      [
        'grant_owned_item',
        {
          id: 'item-2',
          owner: { kind: 'character', id: 'pc-1' },
          itemRef: { kind: 'item', id: 'rope' },
          quantity: 2,
          location: 'carried',
          moduleState: {},
          createdAt: '2026-04-22 10:01:00',
          updatedAt: '2026-04-22 10:01:00'
        }
      ],
      [
        'set_owned_item_location',
        {
          id: 'item-2',
          owner: { kind: 'character', id: 'pc-1' },
          itemRef: { kind: 'item', id: 'rope' },
          quantity: 2,
          location: 'assigned',
          assignmentKey: 'main_hand',
          moduleState: {},
          createdAt: '2026-04-22 10:01:00',
          updatedAt: '2026-04-22 10:02:00'
        }
      ],
      [
        'list_power_state',
        {
          granted: [
            {
              owner: { kind: 'character', id: 'pc-1' },
              powerRef: { kind: 'spell', id: 'bless' },
              source: 'lookup'
            }
          ],
          prepared: [
            {
              owner: { kind: 'character', id: 'pc-1' },
              powerRef: { kind: 'spell', id: 'bless' },
              preparedAt: '2026-04-22 10:03:00'
            }
          ]
        }
      ],
      [
        'prepare_power',
        {
          owner: { kind: 'character', id: 'pc-1' },
          powerRef: { kind: 'spell', id: 'bless' },
          preparedAt: '2026-04-22 10:03:00'
        }
      ],
      [
        'unprepare_power',
        {
          ok: true
        }
      ],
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
      [
        'register_narrative_ref',
        {
          refKind: 'npc',
          refId: 'seer',
          displayName: 'The Seer',
          status: 'active',
          metadata: { title: 'oracle' }
        }
      ],
      [
        'upsert_relationship_state',
        {
          id: 'rel-1',
          kind: 'fated_bond',
          sourceRefKind: 'npc',
          sourceRefId: 'seer',
          targetRefKind: 'location',
          targetRefId: 'sanctum',
          summary: 'The seer is tied to the sanctum.',
          visibility: 'gm_hidden',
          promotion: 'none',
          status: 'active',
          strengthValue: null,
          rankKey: null
        }
      ],
      [
        'record_narrative_consequence',
        {
          id: 'con-1',
          kind: 'omens',
          subjectRefKind: 'npc',
          subjectRefId: 'seer',
          targetRefKind: 'location',
          targetRefId: 'sanctum',
          scope: 'scene',
          summary: 'Ash drifts across the threshold.',
          detail: { clue: 'smoke in the water' },
          visibility: 'owner_audit',
          promotion: 'none',
          status: 'active'
        }
      ],
      [
        'advance_narrative_thread',
        {
          id: 'thr-1',
          kind: 'search_party',
          title: 'Search the sanctum',
          subjectRefKind: 'npc',
          subjectRefId: 'seer',
          targetRefKind: 'location',
          targetRefId: 'sanctum',
          summary: 'The party prepares to search the sanctum.',
          visibility: 'reveal_later',
          promotion: 'none',
          status: 'open'
        }
      ],
      [
        'promote_narrative_state',
        {
          id: 'rel-1',
          stateType: 'relationship',
          stateId: 'rel-1',
          promotion: 'mechanical_candidate',
          visibility: 'gm_hidden'
        }
      ],
      [
        'resolve_narrative_state',
        {
          stateType: 'consequence',
          stateId: 'con-1',
          fromStatus: 'active',
          toStatus: 'resolved',
          reasonCode: 'investigated',
          row: {
            id: 'con-1',
            campaignId: 'campaign-1',
            kind: 'omens',
            subjectRefKind: 'npc',
            subjectRefId: 'seer',
            targetRefKind: 'location',
            targetRefId: 'sanctum',
            scope: 'scene',
            summary: 'Ash drifts across the threshold.',
            detailJson: '{"clue":"smoke in the water"}',
            visibility: 'owner_audit',
            promotion: 'none',
            status: 'resolved',
            createdAt: '2026-04-19T10:00:00.000Z',
            updatedAt: '2026-04-19T10:00:00.000Z'
          }
        }
      ],
      [
        'list_narrative_state',
        {
          relationships: [
            {
              id: 'rel-1'
            }
          ],
          consequences: [
            {
              id: 'con-1'
            }
          ],
          threads: [
            {
              id: 'thr-1'
            }
          ]
        }
      ],
      [
        'record_narrative_influence',
        {
          decisionKind: 'narrative_influence',
          explanationRef: 'exp-1',
          eventId: 9001,
          outcomeEventId: 9001,
          stateIds: ['rel-1', 'con-1', 'thr-1'],
          summary: 'The omen redirects the party.'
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
        'instantiate_encounter_entity',
        {
          id: 'wolf_1',
          encounterId: 'enc_1',
          blueprintRef: { kind: 'creature', id: 'wolf' },
          displayName: 'Hungry Wolf',
          summary: ['Beast', 'Fast hunter'],
          sideKey: 'foes',
          moduleState: { challenge: '1/4' },
          status: 'active',
          createdAt: '2026-04-22 10:04:00',
          updatedAt: '2026-04-22 10:04:00'
        }
      ],
      [
        'remove_encounter_entity',
        {
          entityId: 'wolf_1',
          removedCombatantIds: ['wolf_1']
        }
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
      ],
      [
        'get_compendium_entry',
        {
          entry: {
            kind: 'spell',
            id: 'ember_dart',
            name: 'Ember Dart',
            aliases: ['ember-dart'],
            summary: 'A quick burst of fire.',
            text: 'You hurl a mote of fire.',
            tags: ['magic', 'fire'],
            facets: [],
            linkedRules: [{ kind: 'rules_section', id: 'ability_checks' }],
            relationships: [],
            source: [{ sourceId: 'core_rules', citation: 'Core Rules' }],
            data: { level: 1 }
          }
        }
      ],
      [
        'search_compendium',
        {
          records: [
            {
              kind: 'spell',
              id: 'ember_dart',
              name: 'Ember Dart',
              aliases: ['ember-dart'],
              summary: 'A quick burst of fire.',
              text: 'You hurl a mote of fire.',
              tags: ['magic', 'fire'],
              facets: [],
              linkedRules: [{ kind: 'rules_section', id: 'ability_checks' }],
              relationships: [],
              source: [{ sourceId: 'core_rules', citation: 'Core Rules' }],
              data: { level: 1 }
            }
          ]
        }
      ],
      [
        'get_related_compendium',
        {
          related: [
            {
              relationship: {
                kind: 'available_to',
                source: { kind: 'spell', id: 'ember_dart' },
                target: { kind: 'class', id: 'fighter' },
                qualifiers: []
              },
              record: {
                kind: 'spell',
                id: 'ember_dart',
                name: 'Ember Dart',
                aliases: ['ember-dart'],
                summary: 'A quick burst of fire.',
                text: 'You hurl a mote of fire.',
                tags: ['magic', 'fire'],
                facets: [],
                linkedRules: [{ kind: 'rules_section', id: 'ability_checks' }],
                relationships: [],
                source: [{ sourceId: 'core_rules', citation: 'Core Rules' }],
                data: { level: 1 }
              }
            }
          ]
        }
      ],
      [
        'build_play_rules_bundle',
        {
          bundle: {
            recipeId: 'starter_class_reference',
            focusRefs: [{ kind: 'class', id: 'fighter' }],
            records: [
              {
                kind: 'class',
                id: 'fighter',
                name: 'Fighter',
                aliases: [],
                summary: 'Martial expert who thrives in direct combat.',
                tags: ['martial'],
                facets: [],
                linkedRules: [{ kind: 'rules_section', id: 'initiative' }],
                relationships: [],
                source: [{ sourceId: 'core_rules', citation: 'Core Rules' }],
                data: { hitDie: 'd10' }
              }
            ],
            rulesSections: [
              {
                id: 'initiative',
                title: 'Initiative',
                text: 'Act in order.',
                tags: [],
                linkedRules: [],
                relationships: [],
                source: [{ sourceId: 'core_rules', citation: 'Core Rules' }]
              }
            ],
            relationships: []
          }
        }
      ]
    ]);
    const toolInputs = new Map<string, Record<string, unknown>>([
      [
        'list_owned_items',
        {
          owner: { kind: 'character', id: 'pc-1' }
        }
      ],
      [
        'grant_owned_item',
        {
          owner: { kind: 'character', id: 'pc-1' },
          itemRef: { kind: 'item', id: 'rope' },
          quantity: 2
        }
      ],
      [
        'set_owned_item_location',
        {
          itemInstanceId: 'item-2',
          location: 'assigned',
          assignmentKey: 'main_hand'
        }
      ],
      [
        'list_power_state',
        {
          owner: { kind: 'character', id: 'pc-1' }
        }
      ],
      [
        'prepare_power',
        {
          owner: { kind: 'character', id: 'pc-1' },
          powerRef: { kind: 'spell', id: 'bless' }
        }
      ],
      [
        'unprepare_power',
        {
          owner: { kind: 'character', id: 'pc-1' },
          powerRef: { kind: 'spell', id: 'bless' }
        }
      ],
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
      [
        'register_narrative_ref',
        {
          refKind: 'npc',
          refId: 'seer',
          displayName: 'The Seer',
          metadata: { title: 'oracle' }
        }
      ],
      [
        'upsert_relationship_state',
        {
          kind: 'fated_bond',
          source: {
            kind: 'npc',
            id: 'seer'
          },
          target: {
            kind: 'location',
            id: 'sanctum'
          },
          summary: 'The seer is tied to the sanctum.'
        }
      ],
      [
        'record_narrative_consequence',
        {
          kind: 'omens',
          subject: {
            kind: 'npc',
            id: 'seer'
          },
          target: {
            kind: 'location',
            id: 'sanctum'
          },
          scope: 'scene',
          summary: 'Ash drifts across the threshold.',
          detail: { clue: 'smoke in the water' }
        }
      ],
      [
        'advance_narrative_thread',
        {
          threadId: 'thr-1',
          kind: 'search_party',
          title: 'Search the sanctum',
          subject: {
            kind: 'npc',
            id: 'seer'
          },
          target: {
            kind: 'location',
            id: 'sanctum'
          },
          summary: 'The party prepares to search the sanctum.'
        }
      ],
      [
        'promote_narrative_state',
        {
          stateType: 'relationship',
          stateId: 'rel-1',
          promotion: 'mechanical_candidate'
        }
      ],
      [
        'resolve_narrative_state',
        {
          stateType: 'consequence',
          stateId: 'con-1',
          terminalStatus: 'resolved',
          reasonCode: 'investigated'
        }
      ],
      ['list_narrative_state', {}],
      [
        'record_narrative_influence',
        {
          stateIds: ['rel-1', 'con-1', 'thr-1'],
          outcomeEventId: 9001,
          summary: 'The omen redirects the party.'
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
        'instantiate_encounter_entity',
        {
          encounterId: 'enc_1',
          blueprintRef: { kind: 'creature', id: 'wolf' },
          displayNameOverride: 'Hungry Wolf',
          sideKey: 'foes'
        }
      ],
      [
        'remove_encounter_entity',
        {
          entityId: 'wolf_1',
          reasonCode: 'fled'
        }
      ],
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
      [
        'start_rest',
        {
          restStateId: 'rest_1',
          restKindId: 'breather',
          subjects: [{ kind: 'character', id: 'pc-1' }]
        }
      ],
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
      ['interrupt_rest', { restStateId: 'rest_1' }],
      ['get_compendium_entry', { kind: 'spell', idOrName: 'Ember Dart' }],
      [
        'search_compendium',
        { kind: 'spell', query: 'fire', filters: [{ key: 'level', equals: 1 }] }
      ],
      [
        'get_related_compendium',
        {
          ref: { kind: 'class', id: 'fighter' },
          direction: 'reverse',
          relationshipKinds: ['available_to'],
          targetKinds: ['spell'],
          limit: 3
        }
      ],
      [
        'build_play_rules_bundle',
        {
          recipeId: 'starter_class_reference',
          focusRefs: [{ kind: 'class', id: 'fighter' }]
        }
      ]
    ]);

    mcpHarness.execute.mockImplementation((name: string) =>
      promiseTry(() => {
        const output = outputs.get(name);

        switch (name) {
          case 'get_compendium_entry':
            return (output as { entry: unknown }).entry;
          case 'search_compendium':
            return (output as { records: unknown }).records;
          case 'get_related_compendium':
            return (output as { related: unknown }).related;
          case 'build_play_rules_bundle':
            return (output as { bundle: unknown }).bundle;
          default:
            return output;
        }
      })
    );

    try {
      await startMcpServer(options);
    } finally {
      consoleErrorSpy.mockRestore();
    }

    expect(vi.mocked(createPersistentToolRegistry)).toHaveBeenCalledWith(options);
    expect(mcpHarness.connect).toHaveBeenCalledTimes(1);
    expect(mcpHarness.StdioServerTransport).toHaveBeenCalledTimes(1);
    expect(
      [...mcpHarness.tools.keys()].filter(
        (toolName): toolName is (typeof runtimeToolNames)[number] =>
          runtimeToolNames.includes(toolName as (typeof runtimeToolNames)[number])
      )
    ).toEqual(runtimeToolNames);

    const getRegisteredTool = (toolName: string) =>
      defined(mcpHarness.tools.get(toolName), `${toolName} tool`);
    const registerNarrativeRefSchema = getRegisteredTool('register_narrative_ref').config
      .inputSchema as {
      safeParse: (input: unknown) => { success: boolean };
    };
    const advanceNarrativeThreadSchema = getRegisteredTool('advance_narrative_thread').config
      .inputSchema as {
      safeParse: (input: unknown) => { success: boolean };
    };
    const promoteNarrativeStateSchema = getRegisteredTool('promote_narrative_state').config
      .inputSchema as {
      safeParse: (input: unknown) => { success: boolean };
    };
    const listNarrativeStateSchema = getRegisteredTool('list_narrative_state').config
      .inputSchema as {
      safeParse: (input: unknown) => { success: boolean };
    };
    const registerNarrativeRefOutputSchema = getRegisteredTool('register_narrative_ref').config
      .outputSchema as {
      safeParse: (input: unknown) => { success: boolean };
    };
    const upsertRelationshipStateOutputSchema = getRegisteredTool('upsert_relationship_state')
      .config.outputSchema as {
      safeParse: (input: unknown) => { success: boolean };
    };
    const recordNarrativeConsequenceOutputSchema = getRegisteredTool('record_narrative_consequence')
      .config.outputSchema as {
      safeParse: (input: unknown) => { success: boolean };
    };
    const advanceNarrativeThreadOutputSchema = getRegisteredTool('advance_narrative_thread').config
      .outputSchema as {
      safeParse: (input: unknown) => { success: boolean };
    };
    const promoteNarrativeStateOutputSchema = getRegisteredTool('promote_narrative_state').config
      .outputSchema as {
      safeParse: (input: unknown) => { success: boolean };
    };
    const resolveNarrativeStateOutputSchema = getRegisteredTool('resolve_narrative_state').config
      .outputSchema as {
      safeParse: (input: unknown) => { success: boolean };
    };
    const listNarrativeStateOutputSchema = getRegisteredTool('list_narrative_state').config
      .outputSchema as {
      safeParse: (input: unknown) => { success: boolean };
    };
    const recordNarrativeInfluenceOutputSchema = getRegisteredTool('record_narrative_influence')
      .config.outputSchema as {
      safeParse: (input: unknown) => { success: boolean };
    };
    const recordNarrativeInfluenceInputSchema = getRegisteredTool('record_narrative_influence')
      .config.inputSchema as {
      safeParse: (input: unknown) => { success: boolean };
    };
    const startRestInputSchema = getRegisteredTool('start_rest').config.inputSchema as {
      subjects: {
        safeParse: (input: unknown) => { success: boolean };
      };
    };

    const narrativeOutputs = {
      register_narrative_ref: {
        campaignId: 'campaign-1',
        refKind: 'npc',
        refId: 'seer',
        displayName: 'The Seer',
        status: 'active',
        metadataJson: '{"title":"oracle"}',
        createdAt: '2026-04-19T10:00:00.000Z',
        updatedAt: '2026-04-19T10:00:00.000Z'
      },
      upsert_relationship_state: {
        id: 'rel-1',
        campaignId: 'campaign-1',
        kind: 'trust',
        sourceRefKind: 'npc',
        sourceRefId: 'seer',
        targetRefKind: 'npc',
        targetRefId: 'oracle',
        summary: 'The seer trusts the oracle.',
        visibility: 'public',
        promotion: 'none',
        status: 'active',
        strengthValue: null,
        rankKey: null,
        createdAt: '2026-04-19T10:00:00.000Z',
        updatedAt: '2026-04-19T10:00:00.000Z'
      },
      record_narrative_consequence: {
        id: 'con-1',
        campaignId: 'campaign-1',
        kind: 'favor_owed',
        subjectRefKind: 'npc',
        subjectRefId: 'seer',
        targetRefKind: 'campaign',
        targetRefId: 'campaign-1',
        scope: 'campaign',
        summary: 'The seer owes the campaign a favor.',
        detailJson: '{"clue":"smoke in the water"}',
        visibility: 'owner_audit',
        promotion: 'none',
        status: 'active',
        createdAt: '2026-04-19T10:00:00.000Z',
        updatedAt: '2026-04-19T10:00:00.000Z'
      },
      advance_narrative_thread: {
        id: 'thr-1',
        campaignId: 'campaign-1',
        kind: 'unresolved_debt',
        title: "Resolve the seer's debt",
        subjectRefKind: 'npc',
        subjectRefId: 'seer',
        targetRefKind: 'location',
        targetRefId: 'sanctum',
        summary: "The party prepares to settle the seer's debt.",
        visibility: 'public',
        promotion: 'none',
        status: 'open',
        createdAt: '2026-04-19T10:00:00.000Z',
        updatedAt: '2026-04-19T10:00:00.000Z'
      },
      promote_narrative_state: {
        id: 'rel-1',
        campaignId: 'campaign-1',
        kind: 'trust',
        sourceRefKind: 'npc',
        sourceRefId: 'seer',
        targetRefKind: 'npc',
        targetRefId: 'oracle',
        summary: 'The seer trusts the oracle.',
        visibility: 'public',
        promotion: 'mechanical_candidate',
        status: 'active',
        strengthValue: null,
        rankKey: null,
        createdAt: '2026-04-19T10:00:00.000Z',
        updatedAt: '2026-04-19T10:00:00.000Z'
      },
      resolve_narrative_state: {
        stateType: 'consequence',
        stateId: 'con-1',
        fromStatus: 'active',
        toStatus: 'resolved',
        reasonCode: 'investigated',
        row: {
          id: 'con-1',
          campaignId: 'campaign-1',
          kind: 'favor_owed',
          subjectRefKind: 'npc',
          subjectRefId: 'seer',
          targetRefKind: 'campaign',
          targetRefId: 'campaign-1',
          scope: 'campaign',
          summary: 'The seer owes the campaign a favor.',
          detailJson: '{"clue":"smoke in the water"}',
          visibility: 'owner_audit',
          promotion: 'none',
          status: 'resolved',
          createdAt: '2026-04-19T10:00:00.000Z',
          updatedAt: '2026-04-19T10:00:00.000Z'
        }
      },
      list_narrative_state: {
        relationships: [
          {
            id: 'rel-1',
            campaignId: 'campaign-1',
            kind: 'trust',
            sourceRefKind: 'npc',
            sourceRefId: 'seer',
            targetRefKind: 'npc',
            targetRefId: 'oracle',
            summary: 'The seer trusts the oracle.',
            visibility: 'public',
            promotion: 'none',
            status: 'active',
            strengthValue: null,
            rankKey: null,
            createdAt: '2026-04-19T10:00:00.000Z',
            updatedAt: '2026-04-19T10:00:00.000Z'
          }
        ],
        consequences: [
          {
            id: 'con-1',
            campaignId: 'campaign-1',
            kind: 'favor_owed',
            subjectRefKind: 'npc',
            subjectRefId: 'seer',
            targetRefKind: 'campaign',
            targetRefId: 'campaign-1',
            scope: 'campaign',
            summary: 'The seer owes the campaign a favor.',
            detailJson: '{"clue":"smoke in the water"}',
            visibility: 'owner_audit',
            promotion: 'none',
            status: 'active',
            createdAt: '2026-04-19T10:00:00.000Z',
            updatedAt: '2026-04-19T10:00:00.000Z'
          }
        ],
        threads: [
          {
            id: 'thr-1',
            campaignId: 'campaign-1',
            kind: 'unresolved_debt',
            title: "Resolve the seer's debt",
            subjectRefKind: 'npc',
            subjectRefId: 'seer',
            targetRefKind: 'location',
            targetRefId: 'sanctum',
            summary: "The party prepares to settle the seer's debt.",
            visibility: 'public',
            promotion: 'none',
            status: 'open',
            createdAt: '2026-04-19T10:00:00.000Z',
            updatedAt: '2026-04-19T10:00:00.000Z'
          }
        ]
      },
      record_narrative_influence: {
        explanationRef: 'exp-1',
        eventId: 9001,
        turnId: 'turn-1',
        policyVersionId: 1,
        stateIds: ['rel-1', 'con-1'],
        visibility: 'owner_audit',
        decisionKind: 'narrative_influence',
        summary: 'The omen redirects the party.',
        outcomeEventId: 9001,
        createdAt: '2026-04-19T10:00:00.000Z'
      }
    } as const;

    expect(
      registerNarrativeRefOutputSchema.safeParse(narrativeOutputs.register_narrative_ref).success
    ).toBe(true);
    expect(
      registerNarrativeRefOutputSchema.safeParse({
        ...narrativeOutputs.register_narrative_ref,
        extra: true
      }).success
    ).toBe(false);
    expect(
      upsertRelationshipStateOutputSchema.safeParse(narrativeOutputs.upsert_relationship_state)
        .success
    ).toBe(true);
    expect(
      recordNarrativeConsequenceOutputSchema.safeParse(
        narrativeOutputs.record_narrative_consequence
      ).success
    ).toBe(true);
    expect(
      advanceNarrativeThreadOutputSchema.safeParse(narrativeOutputs.advance_narrative_thread)
        .success
    ).toBe(true);
    expect(
      promoteNarrativeStateOutputSchema.safeParse(narrativeOutputs.promote_narrative_state).success
    ).toBe(true);
    expect(
      resolveNarrativeStateOutputSchema.safeParse(narrativeOutputs.resolve_narrative_state).success
    ).toBe(true);
    expect(
      listNarrativeStateOutputSchema.safeParse(narrativeOutputs.list_narrative_state).success
    ).toBe(true);
    expect(
      recordNarrativeInfluenceOutputSchema.safeParse(narrativeOutputs.record_narrative_influence)
        .success
    ).toBe(true);
    expect(
      recordNarrativeInfluenceOutputSchema.safeParse({
        ...narrativeOutputs.record_narrative_influence,
        eventId: null
      }).success
    ).toBe(true);
    expect(
      listNarrativeStateOutputSchema.safeParse({
        ...narrativeOutputs.list_narrative_state,
        extra: true
      }).success
    ).toBe(false);

    expect(
      registerNarrativeRefSchema.safeParse({
        refKind: 'npc',
        refId: 'seer',
        displayName: 'The Seer'
      }).success
    ).toBe(true);
    expect(
      registerNarrativeRefSchema.safeParse({
        refKind: 'campaign',
        refId: 'seer',
        displayName: 'The Seer'
      }).success
    ).toBe(false);
    expect(
      advanceNarrativeThreadSchema.safeParse({
        threadId: 'thr-1',
        kind: 'search_party',
        title: 'Search the sanctum',
        subject: {
          kind: 'npc',
          id: 'seer'
        },
        target: {
          kind: 'location',
          id: 'sanctum'
        },
        summary: 'The party prepares to search the sanctum.',
        nextStatus: 'advanced'
      }).success
    ).toBe(true);
    expect(
      advanceNarrativeThreadSchema.safeParse({
        threadId: 'thr-1',
        kind: 'search_party',
        title: 'Search the sanctum',
        subject: {
          kind: 'npc',
          id: 'seer'
        },
        target: {
          kind: 'location',
          id: 'sanctum'
        },
        summary: 'The party prepares to search the sanctum.',
        nextStatus: 'resolved'
      }).success
    ).toBe(false);
    expect(
      promoteNarrativeStateSchema.safeParse({
        stateType: 'thread',
        stateId: 'thr-1',
        promotion: 'mechanical_candidate'
      }).success
    ).toBe(true);
    expect(
      promoteNarrativeStateSchema.safeParse({
        stateType: 'unknown',
        stateId: 'thr-1',
        promotion: 'mechanical_candidate'
      }).success
    ).toBe(false);
    expect(
      promoteNarrativeStateSchema.safeParse({
        stateType: 'thread',
        stateId: 'thr-1',
        promotion: 'legendary'
      }).success
    ).toBe(false);
    expect(
      recordNarrativeInfluenceInputSchema.safeParse({
        stateIds: [],
        outcomeEventId: 9001,
        summary: 'The omen redirects the party.'
      }).success
    ).toBe(false);
    expect(
      recordNarrativeInfluenceInputSchema.safeParse({
        stateIds: ['rel-1'],
        summary: 'The omen redirects the party.'
      }).success
    ).toBe(true);
    expect(
      startRestInputSchema.subjects.safeParse([{ kind: 'character', id: 'pc-1' }]).success
    ).toBe(true);
    expect(
      startRestInputSchema.subjects.safeParse([{ kind: 'encounter_entity', id: 'npc-1' }]).success
    ).toBe(false);
    expect(listNarrativeStateSchema.safeParse({}).success).toBe(true);
    expect(listNarrativeStateSchema.safeParse({ extra: true }).success).toBe(false);

    for (const toolName of runtimeToolNames) {
      const registeredTool = mcpHarness.tools.get(toolName);

      expect(registeredTool, `missing tool ${toolName}`).toBeDefined();

      const reply = await defined(registeredTool, `${toolName} tool`).handler(
        toolInputs.get(toolName) ?? {}
      );
      const output = outputs.get(toolName);

      expect(mcpHarness.execute).toHaveBeenCalledWith(toolName, toolInputs.get(toolName) ?? {});
      expect(reply).toEqual({
        content: [{ type: 'text', text: JSON.stringify(output) }],
        structuredContent: output
      });
    }
  });

  it('omits narrative influence registration when no turn context is available', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const options = {
      campaignId: 'campaign-1',
      dataFile: '/tmp/codex-dm.sqlite',
      systemsRoot: `${process.cwd()}/systems`,
      systemId: 'example-fantasy',
      systemVersion: '0.2.0',
      sessionId: 'session-1'
    };

    try {
      await startMcpServer(options);
    } finally {
      consoleErrorSpy.mockRestore();
    }

    expect(mcpHarness.tools.has('record_narrative_influence')).toBe(false);
  });

  it('passes provider-derived runtime support into the persistent registry', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    await startMcpServer({
      campaignId: 'campaign-1',
      dataFile: '/tmp/codex-dm.sqlite',
      systemsRoot: `${process.cwd()}/systems`,
      systemId: 'dnd5e-basic',
      systemVersion: '1.0.0',
      sessionId: 'session-1',
      turnContextFile: '/tmp/turn-context.json'
    });

    expect(createPersistentToolRegistry).toHaveBeenCalledWith(
      expect.objectContaining({
        advancementDerivedStateLookup: expect.objectContaining({
          resolveTrackRef: expect.any(Function),
          resolveNumericScale: expect.any(Function),
          resolveGrantedAccess: expect.any(Function)
        })
      })
    );

    consoleErrorSpy.mockRestore();
  });
});
