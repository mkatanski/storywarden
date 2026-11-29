import { z } from 'zod';

/** Which side of a zod schema the JSON Schema describes: what parsing accepts, or what it returns. */
export type JsonSchemaIo = 'input' | 'output';

/**
 * A zod schema as the JSON Schema providers take: zod's own, without the `$schema` key. `io` is
 * zod's: `input` describes what parsing accepts, so a field with a default may be left out, which
 * fits tool arguments; `output`, the default, describes what parsing returns, which fits a reply
 * the model must produce in full.
 */
export function toJsonSchema(
  schema: z.ZodType,
  io: JsonSchemaIo = 'output'
): Record<string, unknown> {
  const jsonSchema: Record<string, unknown> = { ...z.toJSONSchema(schema, { io }) };
  delete jsonSchema.$schema;

  return jsonSchema;
}
