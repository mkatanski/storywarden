import { describe, it } from 'vitest';
import * as z from 'zod';
import { defined } from '../support/defined.js';
import { expect } from '../support/expect.js';
import { createToolRegistry } from '#tools/registry.js';
import { nonEmptyStringInputSchema } from '#tools/schemas.js';
import { Tool } from '#tools/tool-decorator.js';

const textInput = z.object({ text: nonEmptyStringInputSchema });
const textOutput = z.object({ text: z.string() }).strict();

/** A tool class with one tool per name; `gated` needs the flag its constructor receives. */
class EchoTools {
  constructor(
    private readonly prefix: string,
    private readonly gateOpen: boolean
  ) {}

  @Tool({ name: 'class_echo', description: 'Echo text.', input: textInput, output: textOutput })
  echo({ text }: z.output<typeof textInput>): Promise<z.output<typeof textOutput>> {
    return Promise.resolve({ text: `${this.prefix}:${text}` });
  }

  @Tool({
    name: 'class_gated',
    description: 'Needs the gate open.',
    input: textInput,
    output: textOutput,
    isAvailable: (tools: EchoTools) => tools.gateOpen
  })
  gated({ text }: z.output<typeof textInput>): Promise<z.output<typeof textOutput>> {
    return Promise.resolve({ text });
  }

  @Tool({ name: 'class_broken', description: 'Breaks.', input: textInput, output: textOutput })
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

/** A class whose only tool is named `class_echo`, like `EchoTools`' first tool. */
class ClashingTools {
  @Tool({ name: 'class_echo', description: 'Clashes.', input: textInput, output: textOutput })
  echo(): Promise<z.output<typeof textOutput>> {
    return Promise.resolve({ text: 'clash' });
  }
}

describe('createToolRegistry', () => {
  it('throws on duplicate tool names', () => {
    expect(() => createToolRegistry([new FirstTools(), new FirstTools()])).toThrow(
      'Duplicate tool name: first'
    );
  });

  it('answers Unknown tool for unavailable and unknown names', async () => {
    const registry = createToolRegistry([new EchoTools('class', false)]);

    await expect(registry.execute('class_gated', { text: 'x' })).rejects.toThrow(
      'Unknown tool: class_gated'
    );
    await expect(registry.execute('nope', {})).rejects.toThrow('Unknown tool: nope');
  });

  it('executes through invoke', async () => {
    const registry = createToolRegistry([new EchoTools('class', true)]);
    const echo = defined(registry.tools.find((tool) => tool.name === 'class_echo'));

    await expect(registry.execute('class_echo', { text: ' hi ' })).resolves.toEqual({
      text: 'class:hi'
    });
    await expect(echo.invoke({ text: 'there' })).resolves.toEqual({ text: 'class:there' });
    await expect(registry.execute('class_echo', { text: '' })).rejects.toThrow(
      /^Input validation error: Invalid arguments for tool class_echo: /
    );
  });

  it('lists the tools of every instance in table order', () => {
    const registry = createToolRegistry([
      new FirstTools(),
      new EchoTools('class', true),
      new LastTools()
    ]);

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

    expect(() => createToolRegistry([new NotATool()])).toThrow(
      'Not a tool provider, it has no @Tool methods: NotATool'
    );
  });

  it('throws on duplicate tool names across tool classes', () => {
    expect(() => createToolRegistry([new EchoTools('class', true), new ClashingTools()])).toThrow(
      'Duplicate tool name: class_echo'
    );
  });

  it('throws on duplicate names of unavailable tools too', () => {
    expect(() =>
      createToolRegistry([new EchoTools('a', false), new EchoTools('b', false)])
    ).toThrow('Duplicate tool name: class_echo');
  });

  it('lists a tool-class tool only when its instance says it is available', async () => {
    const closed = createToolRegistry([new EchoTools('class', false)]);
    const open = createToolRegistry([new EchoTools('class', true)]);

    expect(closed.tools.map((tool) => tool.name)).toEqual(['class_echo', 'class_broken']);
    await expect(closed.execute('class_gated', { text: 'x' })).rejects.toThrow(
      'Unknown tool: class_gated'
    );
    expect(open.tools.map((tool) => tool.name)).toContain('class_gated');
  });

  it('reports input validation errors and tool errors with the contract texts', async () => {
    const registry = createToolRegistry([new EchoTools('class', true)]);

    await expect(registry.execute('class_echo', { text: '' })).rejects.toThrow(
      /^Input validation error: Invalid arguments for tool class_echo: /
    );
    await expect(registry.execute('class_echo', {})).rejects.toThrow(
      /^Input validation error: Invalid arguments for tool class_echo: /
    );
    await expect(registry.execute('class_broken', { text: 'x' })).rejects.toThrow(
      'class tool failed'
    );
  });

  it('lists the five fields of each tool, with invoke bound', async () => {
    const registry = createToolRegistry([new EchoTools('class', true)]);
    const echo = defined(registry.tools[0]);

    expect(Object.keys(echo).sort()).toEqual(['description', 'input', 'invoke', 'name', 'output']);
    expect(echo.input).toBe(textInput);
    expect(echo.output).toBe(textOutput);
    await expect(echo.invoke({ text: 'there' })).resolves.toEqual({ text: 'class:there' });
  });
});
