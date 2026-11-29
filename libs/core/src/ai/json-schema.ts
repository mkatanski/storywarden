import { z } from 'zod';

/**
 * A zod schema as the plain JSON Schema a provider takes: zod's own conversion without the
 * `$schema` key. `io` picks the side of the schema: `'input'` describes what parsing accepts (a
 * tool's arguments, where a field with a default may be left out), `'output'` what parsing returns
 * (a structured reply).
 */
export function toJsonSchema(
  schema: z.ZodType,
  io: 'input' | 'output' = 'output'
): Record<string, unknown> {
  const jsonSchema: Record<string, unknown> = { ...z.toJSONSchema(schema, { io }) };
  delete jsonSchema.$schema;

  return jsonSchema;
}
