import path from 'node:path';
import type { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterEach, beforeEach, describe, it, vi } from 'vitest';
import { defined, expect } from '@storywarden/shared/testing';
import { GameDatabase } from '@storywarden/core/database';
import { ToolRegistries } from '@storywarden/play';

const mcpHarness = vi.hoisted(() => {
  const tools = new Map<
    string,
    {
      config: Record<string, unknown>;
      handler: (input: Record<string, unknown>) => Promise<unknown>;
    }
  >();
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
  // The server builds both with `new`, which an arrow function cannot serve.
  const McpServer = vi.fn().mockImplementation(function () {
    return { registerTool, connect, close };
  });
  const StdioServerTransport = vi.fn().mockImplementation(function () {
    return {};
  });

  return {
    close,
    connect,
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

import { startMcpServer } from './server';
import { checkResultSchema } from '@storywarden/checks/testing';
import {
  runtimeEffectStateSchema,
  runtimeResourceStateSchema,
  runtimeStateEnvelopeSchema
} from '@storywarden/characters/testing';
import { cleanupTempDirs, seedCampaignSession } from './testing/session-fixture';

describe('mcp server schemas', () => {
  it('accepts roll envelopes with 2d20 notation and dropped rolls', () => {
    const parsed = checkResultSchema.parse({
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

// Records the application context the server creates, so a test can close it and check that it
// closed the connection.
const createContext = vi.spyOn(NestFactory, 'createApplicationContext');

function createdApps(): Promise<INestApplicationContext[]> {
  return Promise.all(
    createContext.mock.results.flatMap((result) => (result.type === 'return' ? [result.value] : []))
  );
}

/** The arguments of a seeded session, with a turn context file that names no turn yet. */
async function serverOptions() {
  const options = await seedCampaignSession();

  return {
    ...options,
    turnContextFile: path.join(path.dirname(options.dataFile), 'turn-context.json')
  };
}

function resetMcpHarness() {
  mcpHarness.tools.clear();
  mcpHarness.registerTool.mockClear();
  mcpHarness.connect.mockClear();
  mcpHarness.close.mockClear();
  mcpHarness.McpServer.mockClear();
  mcpHarness.StdioServerTransport.mockClear();
}

function getRegisteredTool(toolName: string) {
  return defined(mcpHarness.tools.get(toolName), `${toolName} tool`);
}

describe('startMcpServer', () => {
  beforeEach(() => {
    resetMcpHarness();
  });

  afterEach(async () => {
    await Promise.all((await createdApps()).map((app) => app.close()));
    createContext.mockClear();
    await cleanupTempDirs();
  });

  it("builds the session's registry from its arguments and connects one stdio transport", async () => {
    await startMcpServer(await serverOptions());

    expect(mcpHarness.McpServer).toHaveBeenCalledWith({ name: 'codex-dm', version: '0.1.0' });
    // A turn context file makes the tool that records narrative influence available.
    expect(mcpHarness.tools.has('record_narrative_influence')).toBe(true);
    expect(mcpHarness.connect).toHaveBeenCalledTimes(1);
    expect(mcpHarness.StdioServerTransport).toHaveBeenCalledTimes(1);
    expect(mcpHarness.close).not.toHaveBeenCalled();
  });

  it('closes its context again when the transport fails to connect', async () => {
    mcpHarness.connect.mockRejectedValueOnce(new Error('stdio unavailable'));

    await expect(startMcpServer(await serverOptions())).rejects.toThrow('stdio unavailable');
    expect(mcpHarness.close).toHaveBeenCalledTimes(1);

    const [app] = await createdApps();
    expect(
      defined(app, 'application context').get<GameDatabase>(GameDatabase).connection.isOpen
    ).toBe(false);
  });

  it('registers every registry tool through the loop and wraps its result', async () => {
    const app = await startMcpServer(await serverOptions());
    const rollDice = defined(
      app
        .get(ToolRegistries)
        .create({ turnContextAvailable: true })
        .tools.find((tool) => tool.name === 'roll_dice'),
      'roll_dice in the registry'
    );

    expect(mcpHarness.registerTool).toHaveBeenCalledWith(
      'roll_dice',
      {
        description: rollDice.description,
        inputSchema: rollDice.input,
        outputSchema: rollDice.output,
        annotations: { readOnlyHint: true }
      },
      expect.any(Function)
    );
    const out = { notation: '1d20', rolls: [13], modifier: 0, total: 13 };
    await expect(
      getRegisteredTool('roll_dice').handler({ notation: '1d20', seed: 7 })
    ).resolves.toEqual({
      content: [{ type: 'text', text: JSON.stringify(out) }],
      structuredContent: out
    });
  });

  it('registers exactly the tools the registry lists, in its order', async () => {
    // Without a turn context file.
    const app = await startMcpServer(await seedCampaignSession());
    const names = app
      .get(ToolRegistries)
      .create({ turnContextAvailable: false })
      .tools.map((tool) => tool.name);

    expect([...mcpHarness.tools.keys()]).toEqual(names);
    expect(mcpHarness.registerTool).toHaveBeenCalledTimes(56);
  });

  it('annotates the read-only tools with readOnlyHint, and no other tool', async () => {
    const app = await startMcpServer(await seedCampaignSession());
    const tools = app.get(ToolRegistries).create({ turnContextAvailable: false }).tools;

    expect(
      [...mcpHarness.tools].map(([name, { config }]) => [name, config['annotations']])
    ).toEqual(tools.map((tool) => [tool.name, tool.readOnly ? { readOnlyHint: true } : undefined]));
  });
});
