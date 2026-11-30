import { describe, it } from 'vitest';
import * as z from 'zod';
import type { CampaignContext, SessionContext } from '@storywarden/shared/domain';
import { defined, expect } from '@storywarden/shared/testing';
import {
  createToolRegistry,
  createToolRegistryOf,
  type RegisteredTool,
  type ToolRegistry
} from './tool-registry';
import { nonEmptyStringInputSchema } from './common.dto';
import { Tool, ToolKind, toolDecorator } from './tool.decorator';

const textInput = z.object({ text: nonEmptyStringInputSchema });
const textOutput = z.object({ text: z.string() }).strict();

const withTurn = { turnContextAvailable: true };
const withoutTurn = { turnContextAvailable: false };

const session: SessionContext = {
  campaignId: 'campaign-1',
  system: { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' },
  sessionId: 'session-1'
};

/**
 * A tool class with one tool per name; `echo` is read-only and hides an echo of `secret`, `gated`
 * needs a turn context, `broken` is destructive.
 */
class EchoTools {
  constructor(private readonly prefix: string) {}

  @Tool({
    name: 'class_echo',
    description: 'Echo text.',
    input: textInput,
    output: textOutput,
    readOnly: true,
    hidesResult: ({ text }) => text.endsWith(':secret')
  })
  echo({ text }: z.output<typeof textInput>): Promise<z.output<typeof textOutput>> {
    return Promise.resolve({ text: `${this.prefix}:${text}` });
  }

  @Tool({
    name: 'class_gated',
    description: 'Needs a turn context.',
    input: textInput,
    output: textOutput,
    isAvailable: ({ turnContextAvailable }) => turnContextAvailable
  })
  gated({ text }: z.output<typeof textInput>): Promise<z.output<typeof textOutput>> {
    return Promise.resolve({ text });
  }

  @Tool({
    name: 'class_broken',
    description: 'Breaks.',
    input: textInput,
    output: textOutput,
    destructive: true
  })
  broken(): Promise<z.output<typeof textOutput>> {
    return Promise.reject(new Error('class tool failed'));
  }
}

/** A class with one tool, `first`. */
class FirstTools {
  @Tool({ name: 'first', description: 'Comes first.', input: textInput, output: textOutput })
  first({ text }: z.output<typeof textInput>): Promise<z.output<typeof textOutput>> {
    return Promise.resolve({ text: `first:${text}` });
  }
}

/** A class with one tool, `last`. */
class LastTools {
  @Tool({ name: 'last', description: 'Comes last.', input: textInput, output: textOutput })
  last({ text }: z.output<typeof textInput>): Promise<z.output<typeof textOutput>> {
    return Promise.resolve({ text: `last:${text}` });
  }
}

/** A class whose tool answers with the id of the session of the call. */
class SessionIdTools {
  @Tool({
    name: 'session_id',
    description: 'Names the session.',
    input: z.object({}),
    output: textOutput
  })
  sessionId(
    _input: Record<string, never>,
    call: SessionContext
  ): Promise<z.output<typeof textOutput>> {
    return Promise.resolve({ text: call.sessionId });
  }
}

/** The context of a kind of tool other than the contexts' tools: a client that counts its calls. */
type CountingClient = { calls: number };

const CLIENT_TOOLS = new ToolKind<CountingClient>('ClientTool');
const ClientTool = toolDecorator(CLIENT_TOOLS);

/** A class of client tools, whose tool takes a `CountingClient` as the context of each call. */
class ClientTools {
  @ClientTool({
    name: 'count_call',
    description: 'Counts the call.',
    input: z.object({}),
    output: z.object({ calls: z.number() })
  })
  countCall(_input: Record<string, never>, client: CountingClient): Promise<{ calls: number }> {
    client.calls += 1;
    return Promise.resolve({ calls: client.calls });
  }
}

/** A class whose only tool is named `class_echo`, like `EchoTools`' first tool. */
class ClashingTools {
  @Tool({ name: 'class_echo', description: 'Clashes.', input: textInput, output: textOutput })
  echo(): Promise<z.output<typeof textOutput>> {
    return Promise.resolve({ text: 'clash' });
  }
}

describe('createToolRegistry', () => {
  it('throws on duplicate tool names', () => {
    expect(() => createToolRegistry([new FirstTools(), new FirstTools()], withTurn)).toThrow(
      'Duplicate tool name: first'
    );
  });

  it('answers Unknown tool for unavailable and unknown names', async () => {
    const registry = createToolRegistry([new EchoTools('class')], withoutTurn);

    await expect(registry.execute('class_gated', { text: 'x' }, session)).rejects.toThrow(
      'Unknown tool: class_gated'
    );
    await expect(registry.execute('nope', {}, session)).rejects.toThrow('Unknown tool: nope');
  });

  it('executes through invoke', async () => {
    const registry = createToolRegistry([new EchoTools('class')], withTurn);
    const echo = defined(registry.tools.find((tool) => tool.name === 'class_echo'));

    await expect(registry.execute('class_echo', { text: ' hi ' }, session)).resolves.toEqual({
      text: 'class:hi'
    });
    await expect(echo.invoke({ text: 'there' }, session)).resolves.toEqual({
      text: 'class:there'
    });
    await expect(registry.execute('class_echo', { text: '' }, session)).rejects.toThrow(
      /^Input validation error: Invalid arguments for tool class_echo: /
    );
  });

  it('lists the tools of every instance in table order', () => {
    const registry = createToolRegistry(
      [new FirstTools(), new EchoTools('class'), new LastTools()],
      withTurn
    );

    expect(registry.tools.map((tool) => tool.name)).toEqual([
      'first',
      'class_echo',
      'class_gated',
      'class_broken',
      'last'
    ]);
  });

  it('refuses an object without @Tool methods', () => {
    class NotATool {
      readonly name = 'not_a_tool';
    }

    expect(() => createToolRegistry([new NotATool()], withTurn)).toThrow(
      'Not a tool provider, it has no @Tool methods: NotATool'
    );
  });

  it('throws on duplicate tool names across tool classes', () => {
    expect(() =>
      createToolRegistry([new EchoTools('class'), new ClashingTools()], withTurn)
    ).toThrow('Duplicate tool name: class_echo');
  });

  it('throws on duplicate names of unavailable tools too', () => {
    expect(() => createToolRegistry([new EchoTools('a'), new EchoTools('b')], withoutTurn)).toThrow(
      'Duplicate tool name: class_echo'
    );
  });

  it("lists a tool only when the registry's options make it available", async () => {
    const closed = createToolRegistry([new EchoTools('class')], withoutTurn);
    const open = createToolRegistry([new EchoTools('class')], withTurn);

    expect(closed.tools.map((tool) => tool.name)).toEqual(['class_echo', 'class_broken']);
    await expect(closed.execute('class_gated', { text: 'x' }, session)).rejects.toThrow(
      'Unknown tool: class_gated'
    );
    expect(open.tools.map((tool) => tool.name)).toContain('class_gated');
  });

  it('reports input validation errors and tool errors with the contract texts', async () => {
    const registry = createToolRegistry([new EchoTools('class')], withTurn);

    await expect(registry.execute('class_echo', { text: '' }, session)).rejects.toThrow(
      /^Input validation error: Invalid arguments for tool class_echo: /
    );
    await expect(registry.execute('class_echo', {}, session)).rejects.toThrow(
      /^Input validation error: Invalid arguments for tool class_echo: /
    );
    await expect(registry.execute('class_broken', { text: 'x' }, session)).rejects.toThrow(
      'class tool failed'
    );
  });

  it('lists the eight fields of each tool, with invoke bound', async () => {
    const registry = createToolRegistry([new EchoTools('class')], withTurn);
    const echo = defined(registry.tools[0]);

    expect(Object.keys(echo).sort()).toEqual([
      'description',
      'destructive',
      'hidesResult',
      'input',
      'invoke',
      'name',
      'output',
      'readOnly'
    ]);
    expect(echo.input).toBe(textInput);
    expect(echo.output).toBe(textOutput);
    await expect(echo.invoke({ text: 'there' }, session)).resolves.toEqual({
      text: 'class:there'
    });
  });

  it('keeps whether each tool is read-only or destructive, in the registry and bound to a session', () => {
    const registry = createToolRegistry([new EchoTools('class')], withTurn);
    const effects = (tools: readonly { name: string; readOnly: boolean; destructive: boolean }[]) =>
      tools.map((tool) => [tool.name, tool.readOnly, tool.destructive]);
    const expected = [
      ['class_echo', true, false],
      ['class_gated', false, false],
      ['class_broken', false, true]
    ];

    expect(effects(registry.tools)).toEqual(expected);
    expect(effects(registry.bind(session).tools)).toEqual(expected);
  });

  it('keeps whether a result of each tool is hidden, in the registry and bound to a session', () => {
    const registry = createToolRegistry([new EchoTools('class')], withTurn);

    for (const tools of [registry.tools, registry.bind(session).tools]) {
      const echo = defined(tools[0]);

      expect(echo.hidesResult({ text: 'class:secret' })).toBe(true);
      expect(echo.hidesResult({ text: 'class:open' })).toBe(false);
      expect(defined(tools[1]).hidesResult({ text: 'class:secret' })).toBe(false);
    }
  });

  it('hands each call the session it names', async () => {
    const registry = createToolRegistry([new SessionIdTools()], withTurn);

    await expect(registry.execute('session_id', {}, session)).resolves.toEqual({
      text: 'session-1'
    });
    await expect(
      registry.execute('session_id', {}, { ...session, sessionId: 'session-2' })
    ).resolves.toEqual({ text: 'session-2' });
  });

  it("builds the registry of another kind of tool, which hands each call that kind's context", async () => {
    const registry = createToolRegistryOf(CLIENT_TOOLS, [new ClientTools()], withTurn);
    const client = { calls: 0 };

    await expect(registry.execute('count_call', {}, client)).resolves.toEqual({ calls: 1 });
    await expect(defined(registry.tools[0]).invoke({}, client)).resolves.toEqual({ calls: 2 });
    await expect(registry.bind(client).execute('count_call', {})).resolves.toEqual({ calls: 3 });
  });

  it('refuses a tool class of another kind, which is no provider of this one', () => {
    expect(() => createToolRegistry([new ClientTools()], withTurn)).toThrow(
      'Not a tool provider, it has no @Tool methods: ClientTools'
    );
    expect(() => createToolRegistryOf(CLIENT_TOOLS, [new FirstTools()], withTurn)).toThrow(
      'Not a tool provider, it has no @ClientTool methods: FirstTools'
    );
  });

  it('refuses, at type level, to widen a registry to a broader context than its tools take', () => {
    const registry = createToolRegistry([new SessionIdTools()], withTurn);
    // The `@ts-expect-error` lines below fail `npm run check` if a registry of session tools, or one
    // of its tools, can be read as one of campaign tools, whose callers could then hand a session
    // tool a context with no session.
    // @ts-expect-error -- a campaign context is no session context
    const widened: ToolRegistry<CampaignContext> = registry;
    // @ts-expect-error -- a campaign context is no session context
    const widenedTool: RegisteredTool<CampaignContext> = defined(registry.tools[0]);

    expect(widened).toBe(registry);
    expect(widenedTool).toBe(registry.tools[0]);
  });

  describe('bind', () => {
    it('lists the same tools with the same eight fields, bound to the session', async () => {
      const registry = createToolRegistry([new EchoTools('class'), new SessionIdTools()], withTurn);
      const bound = registry.bind(session);
      const echo = defined(bound.tools[0]);

      expect(bound.tools.map((tool) => tool.name)).toEqual(registry.tools.map((tool) => tool.name));
      expect(Object.keys(echo).sort()).toEqual([
        'description',
        'destructive',
        'hidesResult',
        'input',
        'invoke',
        'name',
        'output',
        'readOnly'
      ]);
      expect(echo.input).toBe(textInput);
      await expect(echo.invoke({ text: 'there' })).resolves.toEqual({ text: 'class:there' });
      await expect(bound.execute('session_id', {})).resolves.toEqual({ text: 'session-1' });
    });

    it('answers Unknown tool for unavailable and unknown names', async () => {
      const bound = createToolRegistry([new EchoTools('class')], withoutTurn).bind(session);

      await expect(bound.execute('class_gated', { text: 'x' })).rejects.toThrow(
        'Unknown tool: class_gated'
      );
      await expect(bound.execute('nope', {})).rejects.toThrow('Unknown tool: nope');
    });
  });
});
