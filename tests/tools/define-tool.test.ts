import { describe, it, vi } from 'vitest';
import * as z from 'zod';
import { expect } from '../support/expect.js';
import { defineTool } from '../../src/tools/define-tool.js';
import { nonEmptyStringInputSchema } from '../../src/tools/schemas.js';
import { createFakeToolContext } from './support/fake-tool-context.js';

const echoInput = z.object({ text: nonEmptyStringInputSchema });
const echoOutput = z.object({ text: z.string() }).strict();

describe('defineTool', () => {
  it('passes trimmed input to the handler', async () => {
    const echo = defineTool({
      name: 'echo',
      description: 'Echo text.',
      input: echoInput,
      output: echoOutput,
      handler: ({ text }) => Promise.resolve({ text })
    });

    await expect(echo.invoke({ text: '  hi  ' }, createFakeToolContext())).resolves.toEqual({
      text: 'hi'
    });
  });

  it('rejects invalid input before calling the handler', async () => {
    const handler = vi.fn(({ text }: { text: string }) => Promise.resolve({ text }));
    const echo = defineTool({
      name: 'echo',
      description: 'Echo text.',
      input: echoInput,
      output: echoOutput,
      handler
    });

    await expect(echo.invoke({ text: '   ' }, createFakeToolContext())).rejects.toThrow(
      /^Input validation error: Invalid arguments for tool echo: /
    );
    expect(handler).not.toHaveBeenCalled();
  });

  it('rejects handler output that breaks a strict output schema', async () => {
    const echo = defineTool({
      name: 'echo',
      description: 'Echo text.',
      input: echoInput,
      output: echoOutput,
      handler: ({ text }) => Promise.resolve({ text, extra: 1 })
    });

    await expect(echo.invoke({ text: 'x' }, createFakeToolContext())).rejects.toThrow(
      /^Output validation error: Invalid structured content for tool echo/
    );
  });

  it('is available unless isAvailable says otherwise', () => {
    const always = defineTool({
      name: 'always',
      description: 'Always available.',
      input: echoInput,
      output: echoOutput,
      handler: ({ text }) => Promise.resolve({ text })
    });
    const gated = defineTool({
      name: 'gated',
      description: 'Needs a turn context.',
      input: echoInput,
      output: echoOutput,
      isAvailable: (ctx) => ctx.turnContextAvailable,
      handler: ({ text }) => Promise.resolve({ text })
    });
    const withoutTurnContext = createFakeToolContext({ turnContextAvailable: false });

    expect(always.isAvailable(withoutTurnContext)).toBe(true);
    expect(gated.isAvailable(withoutTurnContext)).toBe(false);
    expect(gated.isAvailable(createFakeToolContext())).toBe(true);
  });
});
