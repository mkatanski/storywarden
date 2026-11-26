import { coreToolFixtures } from './core-tool-fixtures.js';
import { narrativeFixtureOutputs } from './narrative-tool-outputs.js';
import { runtimeToolInputs } from './runtime-tool-inputs.js';
import { runtimeToolOutputs } from './runtime-tool-outputs.js';
import type { ToolFixture } from './types.js';

/**
 * One input and one output fixture per MCP tool. `tool-table.test.ts` checks every tool in the
 * table against its fixture. Outputs are the MCP reply shape, i.e. what `structuredContent`
 * carries.
 */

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

function requireRecord(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`Expected ${label} to be an object fixture`);
  }

  return Object.fromEntries(Object.entries(value));
}

/** One input and one output fixture for every MCP tool. */
export const toolFixtures: ReadonlyMap<string, ToolFixture> = new Map<string, ToolFixture>([
  ...runtimeToolNames.map((name): [string, ToolFixture] => [
    name,
    {
      input: runtimeToolInputs.get(name) ?? {},
      output:
        narrativeFixtureOutputs.get(name) ??
        requireRecord(runtimeToolOutputs.get(name), `${name} output`)
    }
  ]),
  ...coreToolFixtures
]);
