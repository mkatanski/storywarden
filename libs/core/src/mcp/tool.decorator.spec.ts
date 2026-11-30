import { describe, it } from 'vitest';
import * as z from 'zod';
import type { CampaignContext, SessionContext } from '@storywarden/shared/domain';
import { defined, expect } from '@storywarden/shared/testing';
import { SESSION_TOOLS, Tool, ToolKind, toolDecorator } from './tool.decorator';

const toolsOf = (instance: object) => SESSION_TOOLS.toolsOf(instance);

const rollInput = z.object({ notation: z.string(), seed: z.number().int() });
const totalOutput = z.object({ total: z.number().int() });
const emptyInput = z.object({});
const sessionOutput = z.object({ sessionId: z.string(), turnId: z.string().nullable() });

const session: SessionContext = {
  campaignId: 'campaign-1',
  system: { systemModuleId: 'example-fantasy', systemModuleVersion: '0.2.0' },
  sessionId: 'session-1'
};

/**
 * A tool class with one read-only tool, whose totals over 100 are hidden from the players, and one
 * tool gated on the turn context, whose base value comes through the constructor.
 */
class CounterTools {
  constructor(private readonly base: number) {}

  @Tool({
    name: 'add_seed',
    description: 'Adds the seed to the base.',
    input: rollInput,
    output: totalOutput,
    readOnly: true,
    hidesResult: ({ total }) => total > 100
  })
  addSeed(input: z.output<typeof rollInput>): Promise<z.output<typeof totalOutput>> {
    return Promise.resolve({ total: this.base + input.seed });
  }

  @Tool({
    name: 'bonus',
    description: 'Only available with a turn context.',
    input: emptyInput,
    output: totalOutput,
    isAvailable: ({ turnContextAvailable }) => turnContextAvailable
  })
  bonus(): Promise<z.output<typeof totalOutput>> {
    return Promise.resolve({ total: this.base + 1 });
  }

  @Tool({
    name: 'broken_total',
    description: 'Returns what its output schema rejects at run time.',
    input: emptyInput,
    output: totalOutput
  })
  brokenTotal(): Promise<z.output<typeof totalOutput>> {
    return Promise.resolve({ total: this.base + 0.5 });
  }

  /** Not a tool: it carries no `@Tool`. */
  helper(): number {
    return this.base;
  }
}

/** A tool class with one tool whose write a client should have the player approve. */
class ChangeTools {
  @Tool({
    name: 'reset_total',
    description: 'Undoes a choice the owner made.',
    input: emptyInput,
    output: totalOutput,
    destructive: true
  })
  resetTotal(): Promise<z.output<typeof totalOutput>> {
    return Promise.resolve({ total: 0 });
  }
}

/** A tool class whose tool answers with the session of the call. */
class SessionTools {
  @Tool({
    name: 'current_session',
    description: 'Names the session of the call and its turn.',
    input: emptyInput,
    output: sessionOutput
  })
  currentSession(
    _input: z.output<typeof emptyInput>,
    call: SessionContext
  ): Promise<z.output<typeof sessionOutput>> {
    return Promise.resolve({ sessionId: call.sessionId, turnId: call.turn?.turnId ?? null });
  }
}

/** The context of a kind of tool other than the contexts' tools: the caller's name. */
type Caller = { readonly name: string };

/** A kind of tool whose tools take a `Caller`, with its own decorator. */
const CALLER_TOOLS = new ToolKind<Caller>('CallerTool');
const CallerTool = toolDecorator(CALLER_TOOLS);

/** A tool class of the caller kind. */
class CallerTools {
  @CallerTool({
    name: 'greet_caller',
    description: 'Greets the caller of the call.',
    input: emptyInput,
    output: z.object({ greeting: z.string() })
  })
  greetCaller(_input: z.output<typeof emptyInput>, caller: Caller): Promise<{ greeting: string }> {
    return Promise.resolve({ greeting: `Hello, ${caller.name}` });
  }
}

function toolNamed(instance: object, name: string) {
  return defined(
    toolsOf(instance).find((tool) => tool.name === name),
    `${name} tool`
  );
}

describe('@Tool', () => {
  it('registers the decorated methods of each instance in declaration order', () => {
    const tools = toolsOf(new CounterTools(10));

    expect(tools.map((tool) => [tool.name, tool.description])).toEqual([
      ['add_seed', 'Adds the seed to the base.'],
      ['bonus', 'Only available with a turn context.'],
      ['broken_total', 'Returns what its output schema rejects at run time.']
    ]);
    expect(tools[0]?.input).toBe(rollInput);
    expect(tools[0]?.output).toBe(totalOutput);
  });

  it('binds each tool to its own instance', async () => {
    const low = toolNamed(new CounterTools(1), 'add_seed');
    const high = toolNamed(new CounterTools(100), 'add_seed');

    await expect(low.invoke({ notation: '1d6', seed: 2 }, session)).resolves.toEqual({ total: 3 });
    await expect(high.invoke({ notation: '1d6', seed: 2 }, session)).resolves.toEqual({
      total: 102
    });
  });

  it('hands each call its session, with the turn read when the method reads it', async () => {
    const tool = toolNamed(new SessionTools(), 'current_session');
    let turnReads = 0;
    const inTurn: SessionContext = {
      ...session,
      get turn() {
        turnReads += 1;
        return { turnId: 'turn-1', policyVersionId: 1 };
      }
    };

    await expect(tool.invoke({}, session)).resolves.toEqual({
      sessionId: 'session-1',
      turnId: null
    });
    expect(turnReads).toBe(0);
    await expect(tool.invoke({}, inTurn)).resolves.toEqual({
      sessionId: 'session-1',
      turnId: 'turn-1'
    });
    expect(turnReads).toBe(1);
  });

  it("records a tool under its decorator's kind, which hands each call that kind's context", async () => {
    const [tool] = CALLER_TOOLS.toolsOf(new CallerTools());

    await expect(defined(tool).invoke({}, { name: 'Ada' })).resolves.toEqual({
      greeting: 'Hello, Ada'
    });
    // Each kind keeps its own records: a caller tool is no session tool.
    expect(toolsOf(new CallerTools())).toEqual([]);
    expect(CALLER_TOOLS.toolsOf(new SessionTools())).toEqual([]);
  });

  it("asks the registry's options whether a tool is available", () => {
    const withTurn = { turnContextAvailable: true };
    const withoutTurn = { turnContextAvailable: false };

    expect(toolNamed(new CounterTools(0), 'bonus').isAvailable(withTurn)).toBe(true);
    expect(toolNamed(new CounterTools(0), 'bonus').isAvailable(withoutTurn)).toBe(false);
    expect(toolNamed(new CounterTools(0), 'add_seed').isAvailable(withoutTurn)).toBe(true);
  });

  it('marks a tool read-only only when it says so, so a tool that does not say writes', () => {
    const tools = new CounterTools(0);

    expect(toolNamed(tools, 'add_seed').readOnly).toBe(true);
    expect(toolNamed(tools, 'bonus').readOnly).toBe(false);
  });

  it('marks a tool destructive only when it says so', () => {
    const counter = new CounterTools(0);
    const reset = toolNamed(new ChangeTools(), 'reset_total');

    expect([reset.readOnly, reset.destructive]).toEqual([false, true]);
    expect(toolNamed(counter, 'add_seed').destructive).toBe(false);
    expect(toolNamed(counter, 'bonus').destructive).toBe(false);
  });

  it('asks a tool whether one of its results is hidden, and a tool that does not say hides none', () => {
    const tools = new CounterTools(0);

    expect(toolNamed(tools, 'add_seed').hidesResult({ total: 101 })).toBe(true);
    expect(toolNamed(tools, 'add_seed').hidesResult({ total: 3 })).toBe(false);
    expect(toolNamed(tools, 'bonus').hidesResult({ total: 101 })).toBe(false);
  });

  it('runs the tool contract: input parsing and output validation', async () => {
    const tools = new CounterTools(0);

    await expect(
      toolNamed(tools, 'add_seed').invoke({ notation: '1d6', seed: 1.5 }, session)
    ).rejects.toThrow(/^Input validation error: Invalid arguments for tool add_seed: /);
    await expect(toolNamed(tools, 'broken_total').invoke({}, session)).rejects.toThrow(
      /^Output validation error: Invalid structured content for tool broken_total: /
    );
  });

  it('registers nothing for an instance without decorated methods', () => {
    class PlainClass {
      readonly value = 1;
    }

    expect(toolsOf(new PlainClass())).toEqual([]);
  });

  it('rejects, at type level, a method whose types do not match its schemas', () => {
    // Each `@ts-expect-error` below fails `npm run check` if TypeScript stops rejecting the
    // decorator. At run time the decorator still registers the methods.
    class MismatchedTools {
      // @ts-expect-error -- the result does not match the output schema
      @Tool({ name: 'wrong_result', description: 'x', input: rollInput, output: totalOutput })
      wrongResult(): Promise<{ total: string }> {
        return Promise.resolve({ total: 'x' });
      }

      // @ts-expect-error -- the parameter does not match the parsed input
      @Tool({ name: 'wrong_input', description: 'x', input: rollInput, output: totalOutput })
      wrongInput(input: { notation: number }): Promise<z.output<typeof totalOutput>> {
        return Promise.resolve({ total: input.notation });
      }

      // @ts-expect-error -- the parameter needs a field the input schema does not parse
      @Tool({ name: 'extra_input', description: 'x', input: rollInput, output: totalOutput })
      extraInput(input: { seed: number; extra: number }): Promise<z.output<typeof totalOutput>> {
        return Promise.resolve({ total: input.seed + input.extra });
      }

      // @ts-expect-error -- the result is not a promise
      @Tool({ name: 'not_a_promise', description: 'x', input: emptyInput, output: totalOutput })
      notAPromise(): z.output<typeof totalOutput> {
        return { total: 1 };
      }

      // @ts-expect-error -- the context parameter is not a session
      @Tool({ name: 'wrong_context', description: 'x', input: emptyInput, output: totalOutput })
      wrongContext(
        _input: z.output<typeof emptyInput>,
        other: { foo: number }
      ): Promise<z.output<typeof totalOutput>> {
        return Promise.resolve({ total: other.foo });
      }

      // @ts-expect-error -- a caller tool takes a caller, not a session
      @CallerTool({
        name: 'session_caller',
        description: 'x',
        input: emptyInput,
        output: totalOutput
      })
      sessionCaller(
        _input: z.output<typeof emptyInput>,
        call: SessionContext
      ): Promise<z.output<typeof totalOutput>> {
        return Promise.resolve({ total: call.sessionId.length });
      }

      // @ts-expect-error -- a tool that changes nothing has no write to approve
      @Tool({
        name: 'read_only_destructive',
        description: 'x',
        input: emptyInput,
        output: totalOutput,
        readOnly: true,
        destructive: true
      })
      readOnlyDestructive(): Promise<z.output<typeof totalOutput>> {
        return Promise.resolve({ total: 1 });
      }

      // @ts-expect-error -- a static method would register on the class, not on each instance
      @Tool({ name: 'static_tool', description: 'x', input: emptyInput, output: totalOutput })
      static staticTool(): Promise<z.output<typeof totalOutput>> {
        return Promise.resolve({ total: 1 });
      }
    }

    // A static method is recorded on the class itself, which no instance inherits from.
    expect(toolsOf(new MismatchedTools()).map((tool) => tool.name)).toEqual([
      'wrong_result',
      'wrong_input',
      'extra_input',
      'not_a_promise',
      'wrong_context',
      'read_only_destructive'
    ]);
    expect(toolsOf(MismatchedTools)).toEqual([]);
  });

  it('refuses, at type level, to widen a kind to a broader context than its tools take', () => {
    // The `@ts-expect-error` below fails `npm run check` if a session kind can be read as a kind
    // of campaign tools, whose callers could then hand a session tool a context with no session.
    // @ts-expect-error -- a campaign context is no session context
    const widened: ToolKind<CampaignContext> = SESSION_TOOLS;
    const narrowed: ToolKind<SessionContext> = SESSION_TOOLS;

    expect(widened).toBe(narrowed);
  });
});
