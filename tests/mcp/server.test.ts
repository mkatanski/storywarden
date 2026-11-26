import { beforeAll, beforeEach, describe, it, vi } from 'vitest';
import * as z from 'zod';
import type { RegisteredTool } from '../../src/tools/registry.js';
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
  const tableTools: RegisteredTool[] = [];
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
    tableTools,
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
    tools: mcpHarness.tableTools,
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
import { promiseTry } from '../../src/core/promise-try.js';
import { toolTable } from '../../src/tools/tool-table.js';
import {
  narrativeToolOutputs,
  runtimeToolInputs,
  runtimeToolNames,
  runtimeToolOutputs
} from './runtime-tool-fixtures.js';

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

type SafeParseSchema = {
  safeParse: (input: unknown) => { success: boolean };
};

type RuntimeToolName = (typeof runtimeToolNames)[number];

const serverOptionsWithoutTurnContext = {
  campaignId: 'campaign-1',
  dataFile: '/tmp/codex-dm.sqlite',
  systemsRoot: `${process.cwd()}/systems`,
  systemId: 'example-fantasy',
  systemVersion: '0.2.0',
  sessionId: 'session-1'
};

const serverOptions = {
  ...serverOptionsWithoutTurnContext,
  turnContextFile: '/tmp/turn-context.json'
};

function resetMcpHarness() {
  mcpHarness.tools.clear();
  mcpHarness.execute.mockReset();
  mcpHarness.tableTools.splice(0);
  mcpHarness.registerTool.mockClear();
  mcpHarness.connect.mockClear();
  mcpHarness.McpServer.mockClear();
  mcpHarness.StdioServerTransport.mockClear();
  vi.mocked(createPersistentToolRegistry).mockClear();
}

async function startMcpServerQuietly(options: Parameters<typeof startMcpServer>[0]) {
  const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

  try {
    await startMcpServer(options);
  } finally {
    consoleErrorSpy.mockRestore();
  }
}

function getRegisteredTool(toolName: string) {
  return defined(mcpHarness.tools.get(toolName), `${toolName} tool`);
}

function getInputSchema(toolName: string) {
  return getRegisteredTool(toolName).config.inputSchema as SafeParseSchema;
}

function getOutputSchema(toolName: string) {
  return getRegisteredTool(toolName).config.outputSchema as SafeParseSchema;
}

function isRuntimeToolName(toolName: string): toolName is RuntimeToolName {
  return runtimeToolNames.includes(toolName as RuntimeToolName);
}

/** Runtime tools not yet in the tool table, so still registered one by one in `server.ts`. */
const manuallyRegisteredRuntimeToolNames = runtimeToolNames.filter(
  (name) => !toolTable.some((tool) => tool.name === name)
);

/**
 * Stands in for the persistent registry: returns the canned output for a tool, unwrapped the way
 * the real registry returns compendium lookups.
 */
function executeFromFixtures(name: string) {
  return promiseTry(() => {
    const output = runtimeToolOutputs.get(name);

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
  });
}

describe('startMcpServer', () => {
  beforeEach(() => {
    resetMcpHarness();
  });

  it('builds the persistent registry from its options and connects one stdio transport', async () => {
    await startMcpServerQuietly(serverOptions);

    expect(vi.mocked(createPersistentToolRegistry)).toHaveBeenCalledWith(serverOptions);
    expect(mcpHarness.connect).toHaveBeenCalledTimes(1);
    expect(mcpHarness.StdioServerTransport).toHaveBeenCalledTimes(1);
  });

  it('omits narrative influence registration when no turn context is available', async () => {
    await startMcpServerQuietly(serverOptionsWithoutTurnContext);

    expect(mcpHarness.tools.has('record_narrative_influence')).toBe(false);
  });

  it('registers every registry tool through the loop and wraps its result', async () => {
    const input = z.object({ a: z.number() });
    const output = z.object({ doubled: z.number() });
    const out = { doubled: 2 };
    const invoke = vi.fn(() => Promise.resolve(out));

    mcpHarness.tableTools.push({
      name: 'fake_tool',
      description: 'A fake tool.',
      input,
      output,
      invoke
    });

    await startMcpServerQuietly(serverOptions);

    expect(mcpHarness.registerTool).toHaveBeenCalledWith(
      'fake_tool',
      { description: 'A fake tool.', inputSchema: input, outputSchema: output },
      expect.any(Function)
    );
    await expect(getRegisteredTool('fake_tool').handler({ a: 1 })).resolves.toEqual({
      content: [{ type: 'text', text: JSON.stringify(out) }],
      structuredContent: out
    });
    expect(invoke).toHaveBeenCalledWith({ a: 1 });
  });

  it('passes provider-derived runtime support into the persistent registry', async () => {
    await startMcpServerQuietly({
      ...serverOptions,
      systemId: 'dnd5e-basic',
      systemVersion: '1.0.0'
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
  });
});

describe('startMcpServer runtime tools', () => {
  beforeAll(async () => {
    resetMcpHarness();
    mcpHarness.execute.mockImplementation(executeFromFixtures);
    await startMcpServerQuietly(serverOptions);
  });

  beforeEach(() => {
    mcpHarness.execute.mockClear();
  });

  it('registers the runtime tools that are not in the tool table yet', () => {
    expect(new Set([...mcpHarness.tools.keys()].filter(isRuntimeToolName))).toEqual(
      new Set(manuallyRegisteredRuntimeToolNames)
    );
  });

  it.each(manuallyRegisteredRuntimeToolNames)(
    '%s forwards its input to the registry and wraps the output in a reply envelope',
    async (toolName) => {
      const input = runtimeToolInputs.get(toolName) ?? {};
      const output = runtimeToolOutputs.get(toolName);

      const reply = await getRegisteredTool(toolName).handler(input);

      expect(mcpHarness.execute).toHaveBeenCalledWith(toolName, input);
      expect(reply).toEqual({
        content: [{ type: 'text', text: JSON.stringify(output) }],
        structuredContent: output
      });
    }
  );

  it('start_rest accepts character subjects only', () => {
    const startRestInputSchema = getRegisteredTool('start_rest').config.inputSchema as {
      subjects: SafeParseSchema;
    };

    expect(
      startRestInputSchema.subjects.safeParse([{ kind: 'character', id: 'pc-1' }]).success
    ).toBe(true);
    expect(
      startRestInputSchema.subjects.safeParse([{ kind: 'encounter_entity', id: 'npc-1' }]).success
    ).toBe(false);
  });

  describe('narrative tool schemas', () => {
    it.each(Object.entries(narrativeToolOutputs))(
      '%s output schema accepts a row',
      (toolName, row) => {
        expect(getOutputSchema(toolName).safeParse(row).success).toBe(true);
      }
    );

    it('rejects unknown keys in narrative outputs', () => {
      expect(
        getOutputSchema('register_narrative_ref').safeParse({
          ...narrativeToolOutputs.register_narrative_ref,
          extra: true
        }).success
      ).toBe(false);
      expect(
        getOutputSchema('list_narrative_state').safeParse({
          ...narrativeToolOutputs.list_narrative_state,
          extra: true
        }).success
      ).toBe(false);
    });

    it('record_narrative_influence output accepts a null event id', () => {
      expect(
        getOutputSchema('record_narrative_influence').safeParse({
          ...narrativeToolOutputs.record_narrative_influence,
          eventId: null
        }).success
      ).toBe(true);
    });

    it('register_narrative_ref accepts npc refs but not campaign refs', () => {
      const schema = getInputSchema('register_narrative_ref');

      expect(
        schema.safeParse({ refKind: 'npc', refId: 'seer', displayName: 'The Seer' }).success
      ).toBe(true);
      expect(
        schema.safeParse({ refKind: 'campaign', refId: 'seer', displayName: 'The Seer' }).success
      ).toBe(false);
    });

    it('advance_narrative_thread accepts advanced but not resolved as the next status', () => {
      const schema = getInputSchema('advance_narrative_thread');
      const threadInput = {
        threadId: 'thr-1',
        kind: 'search_party',
        title: 'Search the sanctum',
        subject: { kind: 'npc', id: 'seer' },
        target: { kind: 'location', id: 'sanctum' },
        summary: 'The party prepares to search the sanctum.'
      };

      expect(schema.safeParse({ ...threadInput, nextStatus: 'advanced' }).success).toBe(true);
      expect(schema.safeParse({ ...threadInput, nextStatus: 'resolved' }).success).toBe(false);
    });

    it('promote_narrative_state rejects unknown state types and promotion levels', () => {
      const schema = getInputSchema('promote_narrative_state');

      expect(
        schema.safeParse({
          stateType: 'thread',
          stateId: 'thr-1',
          promotion: 'mechanical_candidate'
        }).success
      ).toBe(true);
      expect(
        schema.safeParse({
          stateType: 'unknown',
          stateId: 'thr-1',
          promotion: 'mechanical_candidate'
        }).success
      ).toBe(false);
      expect(
        schema.safeParse({
          stateType: 'thread',
          stateId: 'thr-1',
          promotion: 'legendary'
        }).success
      ).toBe(false);
    });

    it('record_narrative_influence requires a state id but not an outcome event', () => {
      const schema = getInputSchema('record_narrative_influence');

      expect(
        schema.safeParse({
          stateIds: [],
          outcomeEventId: 9001,
          summary: 'The omen redirects the party.'
        }).success
      ).toBe(false);
      expect(
        schema.safeParse({
          stateIds: ['rel-1'],
          summary: 'The omen redirects the party.'
        }).success
      ).toBe(true);
    });

    it('list_narrative_state accepts no arguments', () => {
      const schema = getInputSchema('list_narrative_state');

      expect(schema.safeParse({}).success).toBe(true);
      expect(schema.safeParse({ extra: true }).success).toBe(false);
    });
  });
});
