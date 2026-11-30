// A deliberate deep import of an undocumented SDK module: the public helpers built on
// `toStrictJsonSchema` (`zodTextFormat`, `zodResponsesFunction`) always force strict mode, and the
// adapter needs to know when a schema cannot be strict. The SDK is pinned with `~` so that only a
// patch release reaches it without review, and the specs pin what the adapter expects of it.
import { toStrictJsonSchema } from 'openai/lib/transform';
import type * as z from 'zod';
import { toJsonSchema, type JsonSchemaIo } from '../../../ai/json-schema';

/** A schema as the API takes it, and whether the API enforces it in strict mode. */
export type OpenAiSchema = {
  readonly schema: Record<string, unknown>;
  readonly strict: boolean;
};

/**
 * Strict mode makes the model's arguments or reply match the schema exactly, but it takes only a
 * subset of JSON Schema: every object closed, every property required, no `oneOf` and no open
 * records. The SDK's `toStrictJsonSchema` rewrites a schema into that subset and throws when it
 * cannot do so without changing what the schema accepts. The common case is a field that is
 * optional but not nullable: strict mode would make the model send `null` for it, which the zod
 * schema rejects. Such a schema goes out non-strict and unchanged, and the tool's `invoke`, or
 * `generate`'s parse, still validates what comes back.
 */
export function toOpenAiSchema(schema: z.ZodType, io: JsonSchemaIo): OpenAiSchema {
  const jsonSchema = toJsonSchema(schema, io);

  try {
    return { schema: { ...toStrictJsonSchema(jsonSchema) }, strict: true };
  } catch {
    return { schema: jsonSchema, strict: false };
  }
}
