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

function incompleteMessage(reason: string | undefined): string {
  switch (reason) {
    case 'max_output_tokens':
      return "OpenAI cut the response off at the model's output token limit.";
    case 'content_filter':
      return "OpenAI's content filter stopped the response.";
    default:
      return `OpenAI stopped the response before it was complete (${reason ?? 'no reason given'}).`;
  }
}

/** Throws a clear error unless the response completed with an answer rather than a refusal. */
function assertAnswered(response: OpenAiResponse): void {
  if (response.status === 'failed') {
    throw new Error(
      `OpenAI could not generate a response: ${response.error?.message ?? 'no reason given'}`
    );
  }

  if (response.status === 'incomplete') {
    throw new Error(incompleteMessage(response.incomplete_details?.reason));
  }

  if (response.status !== 'completed') {
    throw new Error(`OpenAI returned an unfinished response (${response.status ?? 'no status'}).`);
  }

  const refusal = refusalOf(response.output);

  if (refusal !== undefined) {
    throw new Error(`The model refused to answer: ${refusal}`);
  }
}

/**
 * Sends one request and returns its response once it completed with an answer. An API error, a
 * failed or cut-off response and a refusal all reject with a message meant for the player.
 */
export async function createResponse(
  client: OpenAiResponsesClient,
  body: ResponseCreateParamsNonStreaming & { readonly model: string }
): Promise<OpenAiResponse> {
  let response: OpenAiResponse;

  try {
    response = await client.create(body);
  } catch (error) {
    throw toOpenAiError(error, body.model);
  }

  assertAnswered(response);

  return response;
}
