import { readFileSync } from 'node:fs';
import type { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterEach, beforeEach, describe, it, vi } from 'vitest';
import { z } from 'zod';
import { defined, expect } from '@storywarden/shared/testing';
import { GameDatabase } from '@storywarden/core/database';
import { HOST_SERVER_INSTRUCTIONS, HostToolRegistries } from '@storywarden/play';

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
import { cleanupTempDirs, createServerPaths } from './testing/session-fixture';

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

/** The version in the server's `package.json`, the one the Claude Desktop extension declares. */
const SERVER_VERSION = (
  JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
    version: string;
  }
).version;

// Records the application context the server creates, so a test can close it and check that it
// closed the connection.
const createContext = vi.spyOn(NestFactory, 'createApplicationContext');

function createdApps(): Promise<INestApplicationContext[]> {
  return Promise.all(
    createContext.mock.results.flatMap((result) => (result.type === 'return' ? [result.value] : []))
  );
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

  /** The tools a client connection of the server's context gets, in their registration order. */
  function connectionTools(app: INestApplicationContext) {
    return app.get(HostToolRegistries).connect().tools;
  }

  it('needs no campaign or session to start, and connects one stdio transport', async () => {
    await startMcpServer(await createServerPaths());

    expect(mcpHarness.McpServer).toHaveBeenCalledWith(
      { name: 'storywarden', version: SERVER_VERSION },
      { instructions: HOST_SERVER_INSTRUCTIONS }
    );
    // Every session tool is listed before a session is open, the influence tool among them.
    expect(mcpHarness.tools.has('open_session')).toBe(true);
    expect(mcpHarness.tools.has('record_narrative_influence')).toBe(true);
    expect(mcpHarness.connect).toHaveBeenCalledTimes(1);
    expect(mcpHarness.StdioServerTransport).toHaveBeenCalledTimes(1);
    expect(mcpHarness.close).not.toHaveBeenCalled();
  });

  it('closes its context again when the transport fails to connect', async () => {
    mcpHarness.connect.mockRejectedValueOnce(new Error('stdio unavailable'));

    await expect(startMcpServer(await createServerPaths())).rejects.toThrow('stdio unavailable');
    expect(mcpHarness.close).toHaveBeenCalledTimes(1);

    const [app] = await createdApps();
    expect(
      defined(app, 'application context').get<GameDatabase>(GameDatabase).connection.isOpen
    ).toBe(false);
  });

  it('registers every tool through the loop and wraps its result', async () => {
    const app = await startMcpServer(await createServerPaths());
    const status = defined(
      connectionTools(app).find((tool) => tool.name === 'get_play_status'),
      'get_play_status'
    );

    expect(mcpHarness.registerTool).toHaveBeenCalledWith(
      'get_play_status',
      {
        description: status.description,
        inputSchema: status.input,
        outputSchema: status.output,
        annotations: { readOnlyHint: true }
      },
      expect.any(Function)
    );
    const out = { campaign: null, session: null, characterDraft: null };
    await expect(getRegisteredTool('get_play_status').handler({})).resolves.toEqual({
      content: [{ type: 'text', text: JSON.stringify(out) }],
      structuredContent: out
    });
  });

  it("serves one connection: the session tools fail until that connection's model opens a session", async () => {
    await startMcpServer(await createServerPaths());

    await expect(
      getRegisteredTool('roll_dice').handler({ notation: '1d20', seed: 7 })
    ).rejects.toThrow('No session is open: call open_session first.');
  });

  it("registers exactly the tools of a connection, in their order: play's host tools, then the session tools", async () => {
    const app = await startMcpServer(await createServerPaths());
    const names = connectionTools(app).map((tool) => tool.name);

    expect([...mcpHarness.tools.keys()]).toEqual(names);
    expect(names.slice(0, 2)).toEqual(['list_systems', 'list_campaigns']);
    expect(mcpHarness.registerTool).toHaveBeenCalledTimes(88);
  });

  it('annotates the read-only tools with readOnlyHint, the destructive ones with destructiveHint, and no other tool', async () => {
    const app = await startMcpServer(await createServerPaths());
    const tools = connectionTools(app);

    expect(
      [...mcpHarness.tools].map(([name, { config }]) => [name, config['annotations']])
    ).toEqual(
      tools.map((tool) => [
        tool.name,
        tool.readOnly
          ? { readOnlyHint: true }
          : tool.destructive
            ? { destructiveHint: true }
            : undefined
      ])
    );
    // Ending a session without its wrap-up, and the owner's policy changes, which a client that
    // acts on the explicit hint asks about.
    expect(tools.filter((tool) => tool.destructive).map((tool) => tool.name)).toEqual([
      'end_session_without_wrap_up',
      'set_campaign_policy',
      'activate_campaign_policy'
    ]);
  });

  it("marks the text of a hidden result for the model only, and leaves an open result's alone", async () => {
    await startMcpServer(await createServerPaths());
    const call = (name: string, input: Record<string, unknown>) =>
      getRegisteredTool(name).handler(input);
    await call('create_campaign', {
      systemId: 'srd5e-basic',
      systemVersion: '1.0.0',
      name: 'Flooded ruins',
      playMode: 'solo'
    });
    const { structuredContent } = z
      .object({ structuredContent: z.object({ characterId: z.string() }) })
      .parse(await call('import_character', { templateId: 'ironvale-fighter' }));
    await call('open_session', {});
    const check = (source: 'rolled' | 'hidden_roll') =>
      call('resolve_check', {
        profileId: 'ability_check',
        profileArguments: { ability: 'wisdom' },
        actorSubject: { kind: 'character', id: structuredContent.characterId },
        actor: { source, seed: 7 },
        target: { kind: 'dc', value: 12, visibility: 'public' }
      });

    await expect(check('hidden_roll')).resolves.toMatchObject({
      content: [{ type: 'text', annotations: { audience: ['assistant'] } }],
      structuredContent: { rollVisibility: 'hidden' }
    });
    const open = z.object({ content: z.array(z.looseObject({})) }).parse(await check('rolled'));
    expect(open.content[0]).not.toHaveProperty('annotations');
  });
});
