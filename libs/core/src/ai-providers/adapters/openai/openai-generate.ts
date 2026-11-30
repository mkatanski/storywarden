import type * as z from 'zod';
import type { StructuredRequest } from '../../../ai/agent-runtime.port';
import { parseStructuredOutput, StructuredOutputError } from '../../../ai/structured-output';
import type { OpenAiConfig } from '../../../ai/openai-config';
import type { OpenAiResponsesClient } from './openai-client';
import { createResponse, outputTextOf, unusableAnswerOf } from './openai-response';
import { toOpenAiSchema } from './openai-schema';

/**
 * One structured generation: the reply comes back as JSON in the schema's format (structured
 * outputs) and `parseStructuredOutput` reads it. A reply that is not JSON or does not match, a
 * refusal and a cut-off reply all reject with `StructuredOutputError`: the model answered, but
 * there is no usable output. A failed response and an API error are the runtime's own failures.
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
  const unusable = unusableAnswerOf(response);

  if (unusable) {
    throw new StructuredOutputError(unusable.message, { reply: unusable.reply });
  }

  return parseStructuredOutput(outputTextOf(response.output), request.output);
}
