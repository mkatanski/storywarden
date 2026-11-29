import type * as z from 'zod';
import type { StructuredRequest } from '../../agent-runtime.port';
import type { OpenAiConfig } from './config';
import type { OpenAiResponsesClient } from './openai-client';
import { createResponse, outputTextOf } from './openai-response';
import { toOpenAiSchema } from './openai-schema';

/**
 * One structured generation: the reply comes back as JSON in the schema's format (structured
 * outputs), then `request.output` parses it. A reply that is not JSON rejects with a
 * `SyntaxError` and one that does not match with zod's `ZodError`, unwrapped: the agents treat
 * those two as "no usable reply". A refusal, a cut-off response and an API error reject with
 * errors of their own.
 */
export async function generateWithOpenAi<S extends z.ZodType>(
  config: OpenAiConfig,
  client: OpenAiResponsesClient,
  request: StructuredRequest<S>
): Promise<z.output<S>> {
  const { schema, strict } = toOpenAiSchema(request.output, 'output');
  const response = await createResponse(client, {
    model: config.model,
    instructions: request.instructions,
    input: request.input,
    reasoning: { effort: config.reasoningEffort },
    store: false,
    text: { format: { type: 'json_schema', name: 'reply', schema, strict } }
  });
  let reply: unknown;

  try {
    reply = JSON.parse(outputTextOf(response.output));
  } catch (error) {
    throw new SyntaxError('OpenAI returned a reply that is not JSON', { cause: error });
  }

  return request.output.parse(reply);
}
