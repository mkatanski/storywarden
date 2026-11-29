import type {
  BetaMessageParam,
  BetaToolResultBlockParam,
  BetaToolUseBlock
} from '@anthropic-ai/sdk/resources/beta/messages/messages';
import type { AgentSession, AgentSessionSpec, AgentTool } from '../../agent-runtime.port';
import { callAgentTool } from '../../agent-tool-call';
import { sendMessage, type ClaudeClient, type ClaudeReply } from './claude-client';
import { sessionRequest } from './claude-request';
import { replyText, unfinishedReplyError } from './claude-reply';
import type { ClaudeAiConfig } from './config';

/**
 * How many requests one run may send before it gives up: every round of tool calls is one more
 * request, and a model that never stops calling tools must not run up the bill without end.
 */
export const MAX_REQUESTS_PER_RUN = 50;

/**
 * Runs the tools a reply asks for, one after another in the order asked, since they change shared
 * state, and returns all their results as one user message. A failed call becomes an error result
 * the model reads and can correct.
 */
async function toolResultsFor(
  tools: readonly AgentTool[],
  reply: ClaudeReply
): Promise<BetaMessageParam> {
  const calls = reply.content.filter(
    (block): block is BetaToolUseBlock => block.type === 'tool_use'
  );
  const results: BetaToolResultBlockParam[] = [];

  for (const call of calls) {
    const result = await callAgentTool(tools, call.name, call.input);

    results.push(
      result.ok
        ? { type: 'tool_result', tool_use_id: call.id, content: JSON.stringify(result.output) }
        : { type: 'tool_result', tool_use_id: call.id, content: result.error, is_error: true }
    );
  }

  return { role: 'user', content: results };
}

/** A reply as the next request sends it back: every block unchanged, thinking included. */
function assistantTurn(reply: ClaudeReply): BetaMessageParam {
  return { role: 'assistant', content: reply.content };
}

/**
 * One Claude conversation. The session keeps the history itself, append-only for its whole life:
 * every request sends the history so far, each reply goes back unchanged, and nothing earlier is
 * ever edited, because Claude checks that the conversation behind each thinking block is unchanged.
 * Server-side compaction keeps a long session inside the context window (`sessionRequest`).
 *
 * A run appends only replies it continues from. A refusal, a reply cut off at the token limit or a
 * failed request ends the run with an error and leaves the history ending in the run's input or
 * its last tool results; the next run's input follows them, so the model still sees the tool
 * calls that ran.
 */
export function openClaudeSession(
  client: ClaudeClient,
  config: ClaudeAiConfig,
  spec: AgentSessionSpec
): AgentSession {
  const request = sessionRequest(config, spec);
  const history: BetaMessageParam[] = [];

  return {
    async run(input) {
      history.push({ role: 'user', content: input });

      for (let sent = 0; sent < MAX_REQUESTS_PER_RUN; sent += 1) {
        const reply = await sendMessage(client, { ...request, messages: [...history] });

        if (reply.stop_reason === 'end_turn') {
          // A reply without content cannot go back: the API rejects an empty assistant message.
          if (reply.content.length > 0) {
            history.push(assistantTurn(reply));
          }

          return replyText(reply);
        }

        if (reply.stop_reason !== 'tool_use') {
          throw unfinishedReplyError(reply);
        }

        const toolResults = await toolResultsFor(spec.toolAccess.tools, reply);
        history.push(assistantTurn(reply), toolResults);
      }

      throw new Error(
        `Claude was still calling tools after ${MAX_REQUESTS_PER_RUN} requests in one run`
      );
    }
  };
}
