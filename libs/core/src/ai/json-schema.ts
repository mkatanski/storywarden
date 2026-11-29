import { z } from 'zod';

/** Which side of a zod schema the JSON Schema describes: what parsing accepts, or what it returns. */
export type JsonSchemaIo = 'input' | 'output';

/**
 * A zod schema as the JSON Schema providers take: zod's own, without the `$schema` key. `io` is
 * zod's, and a caller must choose it: `input` describes what parsing accepts, so a field with a
 * default may be left out, which fits tool arguments (and only `input` can describe a transform,
 * which several tool inputs use); `output` describes what parsing returns, which fits a reply the
 * model must produce in full.
 */
export function toJsonSchema(schema: z.ZodType, io: JsonSchemaIo): Record<string, unknown> {
  const jsonSchema: Record<string, unknown> = { ...z.toJSONSchema(schema, { io }) };
  delete jsonSchema.$schema;

  return jsonSchema;
}
