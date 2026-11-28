import { getParseErrorMessage } from '@modelcontextprotocol/sdk/server/zod-compat.js';
import { describe, it } from 'vitest';
import * as z from 'zod';
import { expect } from '../support/expect.js';
import { formatParseError } from '#tools/parse-error-message.js';

/**
 * `formatParseError` is pinned to the MCP SDK's `getParseErrorMessage`, so tool error texts stay
 * byte-identical for every caller of the registry. Each case compares the two directly.
 */
describe('formatParseError', () => {
  it.each([
    ['nested path', z.object({ a: z.object({ b: z.string() }) }), { a: { b: 1 } }],
    ['array index', z.object({ list: z.array(z.number()) }), { list: [1, 'x'] }],
    ['root issue', z.string(), 5],
    ['several issues', z.object({ x: z.string(), y: z.number() }), {}],
    ['leading array index', z.array(z.object({ id: z.string() })), [{ id: 1 }]]
  ])('formats a %s like the MCP SDK', (_name, schema, value) => {
    const result = schema.safeParse(value);
    expect(result.success).toBe(false);
    expect(formatParseError(result.error)).toBe(getParseErrorMessage(result.error));
  });

  it('falls back to the message of a non-zod error', () => {
    expect(formatParseError(new Error('boom'))).toBe('boom');
  });

  it('falls back to the string itself', () => {
    expect(formatParseError('plain')).toBe('plain');
  });

  const circular: Record<string, unknown> = {};
  circular.self = circular;

  it.each([
    ['an empty issue list', { issues: [], message: 'empty' }],
    ['an object without a message', { code: 7 }],
    ['an object that cannot be stringified', circular],
    ['undefined', undefined],
    ['null', null],
    ['a number', 42]
  ])('falls back for %s like the MCP SDK', (_name, error) => {
    expect(formatParseError(error)).toBe(getParseErrorMessage(error));
  });
});
