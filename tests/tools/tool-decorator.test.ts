import { describe, it } from 'vitest';
import * as z from 'zod';
import { defined } from '../support/defined.js';
import { expect } from '../support/expect.js';
import { Tool, toolsOf } from '#tools/tool-decorator.js';

const rollInput = z.object({ notation: z.string(), seed: z.number().int() });
const totalOutput = z.object({ total: z.number().int() });
const emptyInput = z.object({});

/** A tool class with one gated tool, whose flag and base value come through the constructor. */
class CounterTools {
  constructor(
    private readonly base: number,
    private readonly bonusAvailable: boolean
  ) {}

  @Tool({
    name: 'add_seed',
    description: 'Adds the seed to the base.',
    input: rollInput,
    output: totalOutput
  })
  addSeed(input: z.output<typeof rollInput>): Promise<z.output<typeof totalOutput>> {
    return Promise.resolve({ total: this.base + input.seed });
  }

  @Tool({
    name: 'bonus',
    description: 'Only available when the constructor says so.',
    input: emptyInput,
    output: totalOutput,
    isAvailable: (tools: CounterTools) => tools.bonusAvailable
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

function toolNamed(instance: object, name: string) {
  return defined(
    toolsOf(instance).find((tool) => tool.name === name),
    `${name} tool`
  );
}

describe('@Tool', () => {
  it('registers the decorated methods of each instance in declaration order', () => {
    const tools = toolsOf(new CounterTools(10, true));

    expect(tools.map((tool) => [tool.name, tool.description])).toEqual([
      ['add_seed', 'Adds the seed to the base.'],
      ['bonus', 'Only available when the constructor says so.'],
      ['broken_total', 'Returns what its output schema rejects at run time.']
    ]);
    expect(tools[0]?.input).toBe(rollInput);
    expect(tools[0]?.output).toBe(totalOutput);
  });

  it('binds each tool to its own instance', async () => {
    const low = toolNamed(new CounterTools(1, true), 'add_seed');
    const high = toolNamed(new CounterTools(100, true), 'add_seed');

    await expect(low.invoke({ notation: '1d6', seed: 2 })).resolves.toEqual({ total: 3 });
    await expect(high.invoke({ notation: '1d6', seed: 2 })).resolves.toEqual({ total: 102 });
  });

  it('asks the instance whether a tool is available', () => {
    expect(toolNamed(new CounterTools(0, true), 'bonus').isAvailable()).toBe(true);
    expect(toolNamed(new CounterTools(0, false), 'bonus').isAvailable()).toBe(false);
    expect(toolNamed(new CounterTools(0, false), 'add_seed').isAvailable()).toBe(true);
  });

  it('runs the tool contract: input parsing and output validation', async () => {
    const tools = new CounterTools(0, true);

    await expect(
      toolNamed(tools, 'add_seed').invoke({ notation: '1d6', seed: 1.5 })
    ).rejects.toThrow(/^Input validation error: Invalid arguments for tool add_seed: /);
    await expect(toolNamed(tools, 'broken_total').invoke({})).rejects.toThrow(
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

      // @ts-expect-error -- a static method would register on the class, not on each instance
      @Tool({ name: 'static_tool', description: 'x', input: emptyInput, output: totalOutput })
      static staticTool(): Promise<z.output<typeof totalOutput>> {
        return Promise.resolve({ total: 1 });
      }
    }

    // A static method's initializer runs on the class, so no instance lists it.
    expect(toolsOf(new MismatchedTools()).map((tool) => tool.name)).toEqual([
      'wrong_result',
      'wrong_input',
      'extra_input',
      'not_a_promise'
    ]);
    expect(toolsOf(MismatchedTools).map((tool) => tool.name)).toEqual(['static_tool']);
  });
});
