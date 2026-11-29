import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { toJsonSchema } from './json-schema';

const rollSchema = z.object({
  check: z.string().min(1),
  bonus: z.number().int().default(0)
});

describe('toJsonSchema', () => {
  it("converts a zod schema to zod's JSON Schema without the $schema key", () => {
    expect(toJsonSchema(z.object({ title: z.string().min(1) }))).toEqual({
      type: 'object',
      properties: { title: { type: 'string', minLength: 1 } },
      required: ['title'],
      additionalProperties: false
    });
  });

  it('describes what parsing returns by default, so a field with a default is required', () => {
    expect(toJsonSchema(rollSchema)).toMatchObject({ required: ['check', 'bonus'] });
    expect(toJsonSchema(rollSchema, 'output')).toEqual(toJsonSchema(rollSchema));
  });

  it('describes what parsing accepts for input, so a field with a default may be left out', () => {
    const inputSchema = toJsonSchema(rollSchema, 'input');

    expect(inputSchema).toMatchObject({ required: ['check'] });
    expect(inputSchema).not.toHaveProperty('$schema');
  });
});
