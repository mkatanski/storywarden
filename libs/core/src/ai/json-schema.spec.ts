import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { toJsonSchema } from './json-schema';

const draftSchema = z.object({
  title: z.string().min(1),
  tone: z.enum(['grim', 'light']).default('light')
});

describe('toJsonSchema', () => {
  it("returns zod's JSON Schema without the $schema key", () => {
    const jsonSchema = toJsonSchema(draftSchema);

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
});
