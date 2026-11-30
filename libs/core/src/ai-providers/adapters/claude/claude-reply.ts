import type { BetaTextBlock } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { StructuredOutputError } from '../../../ai/structured-output';
import type { ClaudeReply } from './claude-client';
import { MAX_TOKENS } from './claude-request';

/** The reply's text blocks, joined as they came; empty when it has none. */
export function replyText(reply: ClaudeReply): string {
  return reply.content
    .filter((block): block is BetaTextBlock => block.type === 'text')
    .map((block) => block.text)
    .join('');
}

function refusalMessage(details: ClaudeReply['stop_details']): string {
  const category = details?.category ? ` (category: ${details.category})` : '';
  const explanation = details?.explanation ? ` ${details.explanation}` : '';

  return `Claude declined to answer this request${category}.${explanation}`;
}

/**
 * The error for a reply that stopped without an answer the adapter can use. A refusal or a reply
 * cut off at the token limit has no complete content, so the adapter reads none of it.
 */
export function unfinishedReplyError(reply: ClaudeReply): Error {
  switch (reply.stop_reason) {
    case 'refusal':
      return new Error(refusalMessage(reply.stop_details));
    case 'max_tokens':
      return new Error(`Claude's reply reached the ${MAX_TOKENS}-token limit before it finished`);
    case 'model_context_window_exceeded':
      return new Error("Claude's reply stopped at the end of the model's context window");
    default:
      return new Error(
        `Claude's reply stopped unexpectedly (stop reason: ${reply.stop_reason ?? 'none'})`
      );
  }
}

/** The stops of a reply that answered but holds no usable output: declined, or out of room. */
const UNUSABLE_OUTPUT_STOPS: ReadonlySet<ClaudeReply['stop_reason']> = new Set([
  'refusal',
  'max_tokens',
  'model_context_window_exceeded'
]);

/**
 * The error for a structured generation that stopped without an answer. A refusal or a cut-off
 * reply is the port's `StructuredOutputError` ("the model replied, but there is no usable
 * output"), with the partial text as `reply` when there is some; any other stop is a failure of
 * the runtime.
 */
export function unfinishedOutputError(reply: ClaudeReply): Error {
  const error = unfinishedReplyError(reply);

  if (!UNUSABLE_OUTPUT_STOPS.has(reply.stop_reason)) {
    return error;
  }

  const text = replyText(reply);

  return new StructuredOutputError(error.message, text === '' ? {} : { reply: text });
}
