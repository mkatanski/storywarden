import { z } from 'zod';

/** The JSON Schema Codex takes as `outputSchema`: zod's JSON Schema without the `$schema` key. */
export function toCodexOutputSchema(schema: z.ZodType): Record<string, unknown> {
  const jsonSchema: Record<string, unknown> = { ...z.toJSONSchema(schema) };
  delete jsonSchema.$schema;

  return jsonSchema;
}
