import type { CadenceSnapshot } from '../../src/cadence/types.js';

/**
 * Canned registry outputs and tool inputs for `server.test.ts`. The MCP server is started there
 * with a mocked persistent registry, so these values only check that each tool forwards its input
 * to the registry and wraps the output in a reply envelope.
 */

export const runtimeToolNames = [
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

export const runtimeToolInputs: ReadonlyMap<string, Record<string, unknown>> = new Map<
  string,
  Record<string, unknown>
>([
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
          displayName: 'Nim',
          subject: { kind: 'character', id: 'pc-1' },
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
      subject: { kind: 'character', id: 'pc-2' },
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
  ['search_compendium', { kind: 'spell', query: 'fire', filters: [{ key: 'level', equals: 1 }] }],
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

export const narrativeToolOutputs = {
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
