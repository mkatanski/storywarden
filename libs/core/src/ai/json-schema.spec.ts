import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { toJsonSchema } from './json-schema';

const draftSchema = z.object({
  title: z.string().min(1),
  tone: z.enum(['grim', 'light']).default('light')
});

describe('toJsonSchema', () => {
  it("describes what parsing returns with io output, without zod's $schema key", () => {
    const jsonSchema = toJsonSchema(draftSchema, 'output');

    expect(jsonSchema).not.toHaveProperty('$schema');
    expect(jsonSchema).toEqual({
      type: 'object',
      properties: {
        title: { type: 'string', minLength: 1 },
        tone: { type: 'string', enum: ['grim', 'light'], default: 'light' }
      },
      required: ['title', 'tone'],
      additionalProperties: false
    });
  });

  it('describes what parsing accepts with io input: a field with a default may be left out', () => {
    const jsonSchema = toJsonSchema(draftSchema, 'input');

    expect(jsonSchema).not.toHaveProperty('$schema');
    expect(jsonSchema.required).toEqual(['title']);
    expect(jsonSchema).not.toHaveProperty('additionalProperties');
  });

  it('describes a transform only with io input, as tool arguments need', () => {
    const idSchema = z.object({ id: z.union([z.string(), z.number()]).transform(String) });

    expect(toJsonSchema(idSchema, 'input')).toMatchObject({
      properties: { id: { anyOf: [{ type: 'string' }, { type: 'number' }] } }
    });
    expect(() => toJsonSchema(idSchema, 'output')).toThrow();
  });
});
