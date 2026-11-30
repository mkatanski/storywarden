import type {
  BetaMessageParam,
  BetaMessageStreamParams,
  BetaToolResultBlockParam,
  BetaToolUseBlock
} from '@anthropic-ai/sdk/resources/beta/messages/messages';
import type { AgentSession, AgentSessionSpec, AgentTool } from '../../../ai/agent-runtime.port';
import { callAgentTool } from '../../../ai/agent-tool-call';
import { sendMessage, type ClaudeClient, type ClaudeReply } from './claude-client';
import { sessionRequest } from './claude-request';
import { replyText, unfinishedReplyError } from './claude-reply';
import type { ClaudeAiConfig } from '../../../ai/claude-config';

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
 * Sends the history until the model answers: runs the tools each reply asks for and appends every
 * reply it continues from. Returns the answer's text, possibly empty.
 */
async function answer(
  client: ClaudeClient,
  request: Omit<BetaMessageStreamParams, 'messages'>,
  tools: readonly AgentTool[],
  history: BetaMessageParam[]
): Promise<string> {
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

    const toolResults = await toolResultsFor(tools, reply);
    history.push(assistantTurn(reply), toolResults);
  }

  throw new Error(
    `Claude was still calling tools after ${MAX_REQUESTS_PER_RUN} requests in one run`
  );
}

/**
 * One Claude conversation. The session keeps the history itself, append-only for its whole life:
 * every request sends the history so far, each reply goes back unchanged, and nothing earlier is
 * ever edited, because Claude checks that the conversation behind each thinking block is unchanged.
 * Server-side compaction keeps a long session inside the context window (`sessionRequest`).
 *
 * A run appends only replies it continues from. A run the model never answered (a refusal, a reply
 * cut off at the token limit, a failed request, an empty reply) takes its input back out, so later
 * requests do not send it again and a retry does not repeat it; removing the end of the history
 * changes no earlier thinking block's conversation. Once a round of tool calls has run, the run
 * keeps it even if it then fails: the tools changed the game, and the next run's input follows
 * those rounds, so the model sees what happened.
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
      const before = history.length;
      history.push({ role: 'user', content: input });

      try {
        return await answer(client, request, spec.toolAccess.tools, history);
      } finally {
        if (history.length === before + 1) {
          history.splice(before);
        }
      }
    }
  };
}
