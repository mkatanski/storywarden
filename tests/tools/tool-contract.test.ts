import { describe, it, vi } from 'vitest';
import * as z from 'zod';
import { expect } from '../support/expect.js';
import { nonEmptyStringInputSchema } from '#tools/schemas.js';
import { invokeTool } from '#tools/tool-contract.js';

const echoInput = z.object({ text: nonEmptyStringInputSchema });
const echoOutput = z.object({ text: z.string() }).strict();
const echo = { name: 'echo', input: echoInput, output: echoOutput };

describe('invokeTool', () => {
  it('passes trimmed input to the handler', async () => {
    await expect(
      invokeTool(echo, { text: '  hi  ' }, ({ text }) => Promise.resolve({ text }))
    ).resolves.toEqual({
      text: 'hi'
    });
  });

  it('rejects invalid input before calling the handler', async () => {
    const handler = vi.fn(({ text }: { text: string }) => Promise.resolve({ text }));

    await expect(invokeTool(echo, { text: '   ' }, handler)).rejects.toThrow(
      /^Input validation error: Invalid arguments for tool echo: /
    );
    expect(handler).not.toHaveBeenCalled();
  });

  it('rejects handler output that breaks a strict output schema', async () => {
    await expect(
      invokeTool(echo, { text: 'x' }, ({ text }) => Promise.resolve({ text, extra: 1 }))
    ).rejects.toThrow(/^Output validation error: Invalid structured content for tool echo/);
  });
});
