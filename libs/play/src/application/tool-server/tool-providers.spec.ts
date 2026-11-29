import { afterAll, describe, it } from 'vitest';
import * as z from 'zod';
import { defined, expect } from '@storywarden/shared/testing';
import { closeSessionFixtures, createSessionFixture } from '../../testing/session-runtime-fixture';
import { toolFixtures } from '../../testing/tool-fixtures';
import { HOST_TOOL_PROVIDERS } from '../../presenters/mcp/host-tool-providers';
import { TOOL_PROVIDERS } from './tool-providers';
import { createToolRegistry } from '@storywarden/core/mcp';
import { ToolRegistries } from './tool-registries';

// Every tool of a session with a turn context, in registration order, as the registry over the
// tool providers of an application context lists them.
const { app } = await createSessionFixture();
const toolRegistries = app.get(ToolRegistries);
const toolTable = toolRegistries.create({ turnContextAvailable: true }).tools;
const toolTableWithoutTurnContext = toolRegistries.create({ turnContextAvailable: false }).tools;

/**
 * The registration order, which is what `tools/list` returns. This test is the one that pins it:
 * the stdio snapshot sorts the tools by name before it compares them.
 */
const registrationOrder = [
  'roll_dice',
  'lookup_rules',
  'get_compendium_entry',
  'search_compendium',
  'get_related_compendium',
  'build_play_rules_bundle',
  'list_characters',
  'export_character_yaml',
  'reload_character_yaml',
  'get_scene_state',
  'update_scene_state',
  'save_checkpoint',
  'load_checkpoint',
  'list_owned_items',
  'grant_owned_item',
  'set_owned_item_location',
  'list_power_state',
  'prepare_power',
  'unprepare_power',
  'instantiate_encounter_entity',
  'remove_encounter_entity',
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
  'resolve_check',
  'resolve_save',
  'resolve_attack',
  'resolve_contest'
];

/**
 * The read-only tools, in registration order: they change no state, so an external GM's call of
 * one outside a turn opens no implicit turn, and MCP clients see `readOnlyHint`. Every other tool
 * writes. `tool-providers.turn-events.spec.ts` calls each of them and checks that it changes
 * nothing but the event log, where only `lookup_rules` logs.
 */
const readOnlyTools = [
  'roll_dice',
  'lookup_rules',
  'get_compendium_entry',
  'search_compendium',
  'get_related_compendium',
  'build_play_rules_bundle',
  'list_characters',
  'get_scene_state',
  'load_checkpoint',
  'list_owned_items',
  'list_power_state',
  'get_character_runtime_state',
  'evaluate_effect_expiry',
  'list_narrative_state',
  'get_cadence_state'
];

afterAll(closeSessionFixtures);

function fixtureFor(name: string) {
  return defined(toolFixtures.get(name), `${name} fixture`);
}

describe('tool table contract', () => {
  it('registers every tool in the pinned order', () => {
    expect(toolTable.map((tool) => tool.name)).toEqual(registrationOrder);
  });

  it('lists one provider per tool class, each resolved from the application context', () => {
    expect(new Set(TOOL_PROVIDERS).size).toBe(TOOL_PROVIDERS.length);
    expect(TOOL_PROVIDERS.map((provider) => app.get<object>(provider))).toEqual(
      TOOL_PROVIDERS.map((provider) => expect.any(provider))
    );
  });

  it("refuses play's host tool classes, so none can join TOOL_PROVIDERS and the external GM's wrapper", () => {
    for (const provider of HOST_TOOL_PROVIDERS) {
      expect(() =>
        createToolRegistry([app.get<object>(provider)], { turnContextAvailable: true })
      ).toThrow(`Not a tool provider, it has no @Tool methods: ${provider.name}`);
    }
  });

  it('leaves out only record_narrative_influence without a turn context', () => {
    expect(toolTableWithoutTurnContext.map((tool) => tool.name)).toEqual(
      registrationOrder.filter((name) => name !== 'record_narrative_influence')
    );
    expect(toolTableWithoutTurnContext).toHaveLength(56);
  });

  it('marks exactly the pinned tools read-only', () => {
    expect(toolTable.filter((tool) => tool.readOnly).map((tool) => tool.name)).toEqual(
      readOnlyTools
    );
  });

  it('has unique tool names', () => {
    expect(new Set(toolTable.map((tool) => tool.name)).size).toBe(toolTable.length);
  });

  it('has a fixture for every tool', () => {
    expect(toolTable.map((tool) => tool.name).filter((name) => !toolFixtures.has(name))).toEqual(
      []
    );
  });

  it('has a fixture for each of the 57 MCP tools', () => {
    expect(toolFixtures.size).toBe(57);
  });

  describe.each(toolTable.map((tool) => [tool.name, tool] as const))('%s', (name, tool) => {
    it('accepts its fixture input', () => {
      expect(tool.input.safeParse(fixtureFor(name).input).success).toBe(true);
    });

    it('parses its input idempotently', () => {
      const once = tool.input.parse(fixtureFor(name).input);

      expect(tool.input.parse(once)).toEqual(once);
    });

    it('accepts its fixture output', () => {
      expect(tool.output.safeParse(fixtureFor(name).output).success).toBe(true);
    });

    it('reports malformed input as validation issues instead of throwing', () => {
      const wrongValues: unknown[] = [undefined, null, 0, '', 'x', [], {}];
      const malformedInputs: unknown[] = [
        ...wrongValues,
        ...Object.keys(fixtureFor(name).input).flatMap((key) =>
          wrongValues.map((value) => ({ ...fixtureFor(name).input, [key]: value }))
        )
      ];

      for (const input of malformedInputs) {
        expect(() => tool.input.safeParse(input), JSON.stringify(input)).not.toThrow();
      }
    });

    it('converts to JSON Schema', () => {
      expect(() => z.toJSONSchema(tool.input, { io: 'input' })).not.toThrow();
      expect(() => z.toJSONSchema(tool.output, { io: 'output' })).not.toThrow();
    });
  });
});
