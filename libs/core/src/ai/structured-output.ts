import type * as z from 'zod';

/**
 * The model replied, but its reply is not the requested output: it is not JSON, it fails the
 * request's schema, or the provider says there is no usable output (a refusal, a cut-off reply).
 * `AgentRuntime.generate` rejects with it; every other rejection is the runtime's own failure.
 * `cause` holds the underlying error and `reply` the model's text, when there is one.
 */
export class StructuredOutputError extends Error {
  override readonly name = 'StructuredOutputError';
  readonly reply: string | undefined;

  constructor(message: string, options: { cause?: unknown; reply?: string } = {}) {
    super(message, { cause: options.cause });
    this.reply = options.reply;
  }
}

function readJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new StructuredOutputError('The model reply is not JSON', { cause: error, reply: text });
  }
}

/**
 * Reads the text of a structured reply: `JSON.parse`, then `schema`. Either failure rejects with
 * `StructuredOutputError`, so every adapter reports an unusable reply the same way.
 */
export function parseStructuredOutput<S extends z.ZodType>(text: string, schema: S): z.output<S> {
  const parsed = schema.safeParse(readJson(text));

  if (!parsed.success) {
    throw new StructuredOutputError('The model reply does not match the requested output', {
      cause: parsed.error,
      reply: text
    });
  }

  return parsed.data;
}
