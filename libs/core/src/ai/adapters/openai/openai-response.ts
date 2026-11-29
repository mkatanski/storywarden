import type {
  ResponseCreateParamsNonStreaming,
  ResponseOutputItem
} from 'openai/resources/responses/responses';
import type { OpenAiResponse, OpenAiResponsesClient } from './openai-client';
import { toOpenAiError } from './openai-errors';

/** The model's text: every `output_text` part of its messages, joined, as the SDK's `output_text`. */
export function outputTextOf(output: readonly ResponseOutputItem[]): string {
  return output
    .flatMap((item) => (item.type === 'message' ? item.content : []))
    .map((part) => (part.type === 'output_text' ? part.text : ''))
    .join('');
}

function refusalOf(output: readonly ResponseOutputItem[]): string | undefined {
  for (const item of output) {
    if (item.type !== 'message') {
      continue;
    }

    const refusal = item.content.find((part) => part.type === 'refusal');

    if (refusal) {
      return refusal.refusal;
    }
  }

  return undefined;
}

/**
 * The output tokens each request may use, reasoning included. A GM turn or a draft at `medium`
 * effort needs a small fraction of it, so a cut-off is rare; every current GPT-6 model allows
 * 128k.
 */
export const MAX_OUTPUT_TOKENS = 64_000;

function incompleteMessage(reason: string | undefined): string {
  switch (reason) {
    case 'max_output_tokens':
      return `OpenAI cut the reply off at its output limit of ${MAX_OUTPUT_TOKENS} tokens, reasoning included.`;
    case 'content_filter':
      return "OpenAI's content filter stopped the reply.";
    default:
      return `OpenAI stopped the reply before it was complete (${reason ?? 'no reason given'}).`;
  }
}

/** Why a response holds no usable answer even though the model answered, with what it said. */
export type UnusableAnswer = { readonly message: string; readonly reply: string | undefined };

/**
 * A refusal, or a reply stopped before its end (the output limit, the content filter): the model
 * answered, but not with something to use. `undefined` for a complete answer.
 */
export function unusableAnswerOf(response: OpenAiResponse): UnusableAnswer | undefined {
  if (response.status === 'incomplete') {
    return {
      message: incompleteMessage(response.incomplete_details?.reason),
      reply: outputTextOf(response.output) || undefined
    };
  }

  const refusal = refusalOf(response.output);

  return refusal === undefined
    ? undefined
    : { message: `The model refused to answer: ${refusal}`, reply: refusal };
}

/** Throws a clear error for a response that ended without an answer: failed, or never finished. */
function assertAnswered(response: OpenAiResponse): void {
  if (response.status === 'failed') {
    throw new Error(
      `OpenAI could not generate a response: ${response.error?.message ?? 'no reason given'}`
    );
  }

  if (response.status !== 'completed' && response.status !== 'incomplete') {
    throw new Error(`OpenAI returned an unfinished response (${response.status ?? 'no status'}).`);
  }
}

/**
 * Sends one request, with the output token limit, and returns its response once the model
 * answered: completed, or cut off (`unusableAnswerOf` tells those apart). An API error, a failed
 * response and one that never finished reject with a message meant for the player.
 */
export async function createResponse(
  client: OpenAiResponsesClient,
  body: ResponseCreateParamsNonStreaming & { readonly model: string }
): Promise<OpenAiResponse> {
  let response: OpenAiResponse;

  try {
    response = await client.create({ ...body, max_output_tokens: MAX_OUTPUT_TOKENS });
  } catch (error) {
    throw toOpenAiError(error, body.model);
  }

  assertAnswered(response);

  return response;
}
