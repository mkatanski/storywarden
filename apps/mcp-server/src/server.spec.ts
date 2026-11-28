import { beforeEach, describe, it, vi } from 'vitest';
import * as z from 'zod';
import type { RegisteredTool } from '@storywarden/core/mcp';
import { defined, expect } from '@storywarden/shared/testing';

const mcpHarness = vi.hoisted(() => {
  const tools = new Map<
    string,
    {
      config: Record<string, unknown>;
      handler: (input: Record<string, unknown>) => Promise<unknown>;
    }
  >();
  const execute = () => Promise.reject(new Error('startMcpServer must not call registry.execute'));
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
  const close = vi.fn(() => Promise.resolve());
  // `startMcpServer` calls both with `new`, which an arrow function cannot serve.
  const McpServer = vi.fn().mockImplementation(function () {
    return { registerTool, connect };
  });
  const StdioServerTransport = vi.fn().mockImplementation(function () {
    return {};
  });

  return {
    close,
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

// The session registry inside play imports this module itself, so the mock names its file.
vi.mock('../../../libs/play/src/application/tool-server/persistent-tool-registry', () => ({
  createPersistentToolRegistry: vi.fn(() =>
    Promise.resolve({
      registry: { tools: mcpHarness.tableTools, execute: mcpHarness.execute },
      close: mcpHarness.close
    })
  )
}));

import { createPersistentToolRegistry } from '@storywarden/play/testing';
import { builtInAdvancementProviders } from '@storywarden/game-systems';
import { startMcpServer } from './server';
import { resolutionResultSchema } from '@storywarden/checks/testing';
import {
  runtimeEffectStateSchema,
  runtimeResourceStateSchema,
  runtimeStateEnvelopeSchema
} from '@storywarden/characters/testing';
import { REPO_SYSTEMS_ROOT } from '@storywarden/game-systems/testing';

describe('mcp server schemas', () => {
  it('accepts roll envelopes with 2d20 notation and dropped rolls', () => {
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
        subject: { kind: 'character', id: 'pc-1' },
        resourceId: 'stamina',
        currentValue: 4,
        maxValue: 6,
        visibility: 'gm_hidden'
      })
    ).toEqual({
      subject: { kind: 'character', id: 'pc-1' },
      resourceId: 'stamina',
      currentValue: 4,
      maxValue: 6,
      visibility: 'gm_hidden'
    });

    expect(
      runtimeEffectStateSchema.parse({
        id: 'fx-1',
        subject: { kind: 'character', id: 'pc-1' },
        effectId: 'watchful_focus',
        status: 'active',
        visibility: 'public',
        durationJson: '{"kind":"step_count","counter":"round","remaining":10}',
        stateJson: '{"source":"test"}'
      })
    ).toEqual({
      id: 'fx-1',
      subject: { kind: 'character', id: 'pc-1' },
      effectId: 'watchful_focus',
      status: 'active',
      visibility: 'public',
      durationJson: '{"kind":"step_count","counter":"round","remaining":10}',
      stateJson: '{"source":"test"}'
    });

    expect(
      runtimeStateEnvelopeSchema.parse({
        subject: { kind: 'character', id: 'pc-1' },
        resources: [],
        effects: []
      })
    ).toEqual({
      subject: { kind: 'character', id: 'pc-1' },
      resources: [],
      effects: []
    });
    expect(
      runtimeStateEnvelopeSchema.safeParse({ characterId: 'pc-1', resources: [], effects: [] })
        .success
    ).toBe(false);
  });
});

const serverOptionsWithoutTurnContext = {
  campaignId: 'campaign-1',
  dataFile: '/tmp/codex-dm.sqlite',
  systemsRoot: REPO_SYSTEMS_ROOT,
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
  mcpHarness.tableTools.splice(0);
  mcpHarness.registerTool.mockClear();
  mcpHarness.connect.mockClear();
  mcpHarness.close.mockClear();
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

describe('startMcpServer', () => {
  beforeEach(() => {
    resetMcpHarness();
  });

  it('builds the persistent registry from its options and connects one stdio transport', async () => {
    await startMcpServerQuietly(serverOptions);

    // The pinned module is loaded once and handed on with the registry it was validated against.
    expect(vi.mocked(createPersistentToolRegistry)).toHaveBeenCalledWith({
      ...serverOptions,
      advancementProviders: builtInAdvancementProviders,
      system: expect.objectContaining({ id: 'example-fantasy', version: '0.2.0' })
    });
    expect(mcpHarness.connect).toHaveBeenCalledTimes(1);
    expect(mcpHarness.StdioServerTransport).toHaveBeenCalledTimes(1);
    expect(mcpHarness.close).not.toHaveBeenCalled();
  });

  it('closes the session tools again when the transport fails to connect', async () => {
    mcpHarness.connect.mockRejectedValueOnce(new Error('stdio unavailable'));

    await expect(startMcpServerQuietly(serverOptions)).rejects.toThrow('stdio unavailable');
    expect(mcpHarness.close).toHaveBeenCalledTimes(1);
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

  it('registers exactly the tools the registry lists', async () => {
    const schema = z.object({});

    for (const name of ['first_tool', 'second_tool']) {
      mcpHarness.tableTools.push({
        name,
        description: `The ${name}.`,
        input: schema,
        output: schema,
        invoke: () => Promise.resolve({})
      });
    }

    await startMcpServerQuietly(serverOptions);

    expect([...mcpHarness.tools.keys()]).toEqual(['first_tool', 'second_tool']);
    expect(mcpHarness.registerTool).toHaveBeenCalledTimes(2);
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
