/** Runtime tool inputs, keyed by tool name. A tool missing here takes `{}`. */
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
  ['get_runtime_state', { subject: { kind: 'character', id: 'pc-1' } }],
  [
    'spend_resource',
    {
      subject: { kind: 'character', id: 'pc-1' },
      resourceId: 'stamina',
      amount: 2,
      reasonCode: 'ability_used'
    }
  ],
  [
    'restore_resource',
    {
      subject: { kind: 'character', id: 'pc-1' },
      resourceId: 'stamina',
      amount: 1,
      reasonCode: 'catch_breath'
    }
  ],
  [
    'set_resource_value',
    {
      subject: { kind: 'character', id: 'pc-1' },
      resourceId: 'stamina',
      value: 3,
      reasonCode: 'gm_adjustment'
    }
  ],
  [
    'apply_effect',
    {
      subject: { kind: 'character', id: 'pc-1' },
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
      subject: { kind: 'character', id: 'pc-1' },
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
      subject: { kind: 'character', id: 'pc-1' },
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
