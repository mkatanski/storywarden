import type { BetaTextBlock } from '@anthropic-ai/sdk/resources/beta/messages/messages';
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
      return new Error("The conversation no longer fits the model's context window");
    default:
      return new Error(
        `Claude's reply stopped unexpectedly (stop reason: ${reply.stop_reason ?? 'none'})`
      );
  }
}

/**
 * The structured value of a reply; the caller validates it against its zod schema. Text that is not
 * JSON throws a `SyntaxError`, which the port's callers read as "no usable reply", as they read the
 * zod error of a value with the wrong shape.
 */
export function parseJsonReply(reply: ClaudeReply): unknown {
  try {
    return JSON.parse(replyText(reply));
  } catch (error) {
    throw new SyntaxError('Claude returned a structured reply that is not JSON', { cause: error });
  }
}
