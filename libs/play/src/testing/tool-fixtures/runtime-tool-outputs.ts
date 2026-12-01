import type { CombatSnapshotReadModel } from '@storywarden/combat';

function createCombatSnapshot(): CombatSnapshotReadModel {
  return {
    activeEncounter: null,
    activeTravel: null,
    activeRest: null,
    elapsed: [],
    counters: []
  };
}

function createCombatMutationResult(input: {
  id: string;
  kind: string;
  scopeType: 'session' | 'encounter' | 'combatant' | 'character';
  scopeId: string;
  cadence?: ReturnType<typeof createCombatSnapshot>;
  derivedContexts?: Array<Record<string, unknown>>;
}) {
  return {
    ok: true as const,
    cadence: input.cadence ?? createCombatSnapshot(),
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

/** Runtime tool outputs, keyed by tool name, in the MCP reply shape. */
export const runtimeToolOutputs: ReadonlyMap<string, unknown> = new Map<string, unknown>([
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
      ],
      preparationRules: ['A level 1 Cleric prepares 4 spells of level 1 or higher.']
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
      subject: { kind: 'character', id: 'pc-1' },
      resources: [
        {
          subject: { kind: 'character', id: 'pc-1' },
          resourceId: 'stamina',
          currentValue: 4,
          maxValue: 6,
          visibility: 'public'
        }
      ],
      effects: [
        {
          id: 'fx-1',
          subject: { kind: 'character', id: 'pc-1' },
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
      subject: { kind: 'character', id: 'pc-1' },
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
      subject: { kind: 'character', id: 'pc-1' },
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
      subject: { kind: 'character', id: 'pc-1' },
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
      subject: { kind: 'character', id: 'pc-1' },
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
      subject: { kind: 'character', id: 'pc-1' },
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
      subject: { kind: 'character', id: 'pc-1' },
      recoveryId: 'breather',
      reasonCode: 'short_rest',
      resourceChanges: [
        {
          subject: { kind: 'character', id: 'pc-1' },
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
  ['get_cadence_state', createCombatSnapshot()],
  [
    'start_combat',
    createCombatMutationResult({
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
    createCombatMutationResult({
      id: 'rec_2',
      kind: 'combat_ended',
      scopeType: 'encounter',
      scopeId: 'enc_1'
    })
  ],
  [
    'add_combatant',
    createCombatMutationResult({
      id: 'rec_3',
      kind: 'combatant_added',
      scopeType: 'encounter',
      scopeId: 'enc_1'
    })
  ],
  [
    'remove_combatant',
    createCombatMutationResult({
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
    createCombatMutationResult({
      id: 'rec_5',
      kind: 'initiative_order_set',
      scopeType: 'encounter',
      scopeId: 'enc_1'
    })
  ],
  [
    'advance_round',
    createCombatMutationResult({
      id: 'rec_6',
      kind: 'round_advanced',
      scopeType: 'encounter',
      scopeId: 'enc_1'
    })
  ],
  [
    'start_combat_turn',
    createCombatMutationResult({
      id: 'rec_7',
      kind: 'turn_started',
      scopeType: 'encounter',
      scopeId: 'enc_1'
    })
  ],
  [
    'end_combat_turn',
    createCombatMutationResult({
      id: 'rec_8',
      kind: 'turn_ended',
      scopeType: 'encounter',
      scopeId: 'enc_1'
    })
  ],
  [
    'consume_action_slot',
    createCombatMutationResult({
      id: 'rec_9',
      kind: 'action_slot_consumed',
      scopeType: 'combatant',
      scopeId: 'pc-1'
    })
  ],
  [
    'advance_time',
    createCombatMutationResult({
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
    createCombatMutationResult({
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
    createCombatMutationResult({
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
    createCombatMutationResult({
      id: 'rec_13',
      kind: 'rest_completed',
      scopeType: 'session',
      scopeId: 'session-1',
      derivedContexts: [{ kind: 'recovery_completed', recoveryId: 'breather' }]
    })
  ],
  [
    'interrupt_rest',
    createCombatMutationResult({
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
