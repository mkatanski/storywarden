import { describe, it } from 'vitest';
import * as z from 'zod';
import { defined } from '../support/defined.js';
import { expect } from '../support/expect.js';
import { defineTool } from '#tools/define-tool.js';
import { createToolRegistry } from '#tools/registry.js';
import { nonEmptyStringInputSchema } from '#tools/schemas.js';
import { Tool } from '#tools/tool-decorator.js';
import { createFakeToolContext } from './support/fake-tool-context.js';

const textInput = z.object({ text: nonEmptyStringInputSchema });
const textOutput = z.object({ text: z.string() }).strict();

function echoTool(name: string) {
  return defineTool({
    name,
    description: `Echo text as ${name}.`,
    input: textInput,
    output: textOutput,
    handler: ({ text }) => Promise.resolve({ text: `${name}:${text}` })
  });
}

const gatedTool = defineTool({
  name: 'gated',
  description: 'Needs a turn context.',
  input: textInput,
  output: textOutput,
  isAvailable: (ctx) => ctx.turnContextAvailable,
  handler: ({ text }) => Promise.resolve({ text })
});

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

/** A class whose only tool is named `echo`, like `echoTool('echo')`. */
class ClashingTools {
  @Tool({ name: 'echo', description: 'Clashes.', input: textInput, output: textOutput })
  echo(): Promise<z.output<typeof textOutput>> {
    return Promise.resolve({ text: 'clash' });
  }
}

describe('createToolRegistry', () => {
  it('throws on duplicate tool names', () => {
    expect(() =>
      createToolRegistry([echoTool('echo'), echoTool('echo')], createFakeToolContext())
    ).toThrow('Duplicate tool name: echo');
  });

  it('lists only available tools', () => {
    const registry = createToolRegistry(
      [echoTool('echo'), gatedTool],
      createFakeToolContext({ turnContextAvailable: false })
    );

    expect(registry.tools.map((tool) => tool.name)).toEqual(['echo']);
  });

  it('answers Unknown tool for unavailable and unknown names', async () => {
    const registry = createToolRegistry(
      [echoTool('echo'), gatedTool],
      createFakeToolContext({ turnContextAvailable: false })
    );

    await expect(registry.execute('gated', { text: 'x' })).rejects.toThrow('Unknown tool: gated');
    await expect(registry.execute('nope', {})).rejects.toThrow('Unknown tool: nope');
  });

  it('executes through invoke', async () => {
    const registry = createToolRegistry([echoTool('echo'), gatedTool], createFakeToolContext());
    const echo = defined(registry.tools.find((tool) => tool.name === 'echo'));

    await expect(registry.execute('echo', { text: ' hi ' })).resolves.toEqual({
      text: 'echo:hi'
    });
    await expect(echo.invoke({ text: 'there' })).resolves.toEqual({ text: 'echo:there' });
    await expect(registry.execute('echo', { text: '' })).rejects.toThrow(
      /^Input validation error: Invalid arguments for tool echo: /
    );
  });

  it('lists tool-class tools and defineTool tools in one ordered table', () => {
    const registry = createToolRegistry(
      [echoTool('first'), new EchoTools('class', true), echoTool('last')],
      createFakeToolContext()
    );

    expect(registry.tools.map((tool) => tool.name)).toEqual([
      'first',
      'class_echo',
      'class_gated',
      'class_broken',
      'last'
    ]);
  });

  it('needs no ToolContext for a table of tool-class instances', async () => {
    const registry = createToolRegistry([new EchoTools('class', true)]);

    await expect(registry.execute('class_echo', { text: ' hi ' })).resolves.toEqual({
      text: 'class:hi'
    });
  });

  it('refuses a defineTool tool without a ToolContext', () => {
    expect(() => createToolRegistry([echoTool('echo')])).toThrow(
      'Tool echo is defined with defineTool and needs a ToolContext'
    );
  });

  it('refuses an object without @Tool methods', () => {
    class NotATool {
      readonly name = 'not_a_tool';
    }

    expect(() => createToolRegistry([new NotATool()])).toThrow(
      'Not a tool provider, it has no @Tool methods: NotATool'
    );
  });

  it('throws on duplicate tool names across both kinds of tool', () => {
    expect(() =>
      createToolRegistry([echoTool('echo'), new ClashingTools()], createFakeToolContext())
    ).toThrow('Duplicate tool name: echo');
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

  it('gives tool-class tools the same error texts as defineTool tools', async () => {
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
