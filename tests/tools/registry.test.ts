import { describe, it } from 'vitest';
import * as z from 'zod';
import { defined } from '../support/defined.js';
import { expect } from '../support/expect.js';
import { defineTool } from '../../src/tools/define-tool.js';
import { createToolRegistry } from '../../src/tools/registry.js';
import { nonEmptyStringInputSchema } from '../../src/tools/schemas.js';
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

describe('createToolRegistry', () => {
  it('throws on duplicate tool names', () => {
    expect(() =>
      createToolRegistry(createFakeToolContext(), [echoTool('echo'), echoTool('echo')])
    ).toThrow('Duplicate tool name: echo');
  });

  it('lists only available tools', () => {
    const registry = createToolRegistry(createFakeToolContext({ turnContextAvailable: false }), [
      echoTool('echo'),
      gatedTool
    ]);

    expect(registry.tools.map((tool) => tool.name)).toEqual(['echo']);
  });

  it('answers Unknown tool for unavailable and unknown names', async () => {
    const registry = createToolRegistry(createFakeToolContext({ turnContextAvailable: false }), [
      echoTool('echo'),
      gatedTool
    ]);

    await expect(registry.execute('gated', { text: 'x' })).rejects.toThrow('Unknown tool: gated');
    await expect(registry.execute('nope', {})).rejects.toThrow('Unknown tool: nope');
  });

  it('executes through invoke', async () => {
    const registry = createToolRegistry(createFakeToolContext(), [echoTool('echo'), gatedTool]);
    const echo = defined(registry.tools.find((tool) => tool.name === 'echo'));

    await expect(registry.execute('echo', { text: ' hi ' })).resolves.toEqual({
      text: 'echo:hi'
    });
    await expect(echo.invoke({ text: 'there' })).resolves.toEqual({ text: 'echo:there' });
    await expect(registry.execute('echo', { text: '' })).rejects.toThrow(
      /^Input validation error: Invalid arguments for tool echo: /
    );
  });
});
