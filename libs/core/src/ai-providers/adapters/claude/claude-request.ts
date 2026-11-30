import type {
  BetaMessageStreamParams,
  BetaTool
} from '@anthropic-ai/sdk/resources/beta/messages/messages';
// The transform behind the SDK's public `zodOutputFormat`, imported on its own because the adapter
// sends the schema without the SDK's parse step (it reads replies with `parseStructuredOutput`).
// It is not documented on its own, so the SDK is pinned with `~`.
import { transformJSONSchema } from '@anthropic-ai/sdk/lib/transform-json-schema';
import type * as z from 'zod';
import type {
  AgentSessionSpec,
  AgentTool,
  StructuredRequest
} from '../../../ai/agent-runtime.port';
import { toJsonSchema } from '../../../ai/json-schema';
import type { ClaudeAiConfig } from '../../../ai/claude-config';

/**
 * The output limit of one request, a GM turn's or a structured generation's. Thinking counts
 * towards it and cannot be switched off on claude-opus-5-5, so a tight limit would cut replies off
 * (and turn a draft into "no output"); Anthropic suggests 64K as the starting point for agentic
 * turns. The request streams, so a large limit risks no timeout, and only the tokens used are
 * billed.
 */
export const MAX_TOKENS = 64_000;

/**
 * Server-side compaction at a token threshold: once a request's input reaches the trigger, the API
 * summarizes the conversation so far into a compaction block at the start of the reply and drops
 * what came before it on later requests. The client only keeps appending replies as they came.
 */
const COMPACTION_BETA = 'compact-2026-01-12';
const COMPACTION_TRIGGER_TOKENS = 150_000;

// Replaces the API's default summarization prompt. The docs advise it whenever tools are defined:
// without it the model sometimes calls a tool instead of summarizing, and the compaction fails.
const COMPACTION_INSTRUCTIONS = [
  'Summarize the conversation so far so that you can continue it from the summary alone.',
  'Keep every fact, name, decision, commitment and open question a later turn may need, and the',
  'tool results that still matter.',
  'Do not call any tools while writing the summary; respond with text only, inside',
  '<summary></summary> tags.'
].join(' ');

function toClaudeTool(tool: AgentTool): BetaTool {
  return {
    name: tool.name,
    description: tool.description,
    input_schema: { ...toJsonSchema(tool.input, 'input'), type: 'object' }
  };
}

/**
 * Everything of a session's requests except the messages. It stays the same for the session's
 * life, so the tools and the system prompt form a stable prefix the API caches: the explicit
 * breakpoint on the system prompt keeps them cached across compactions, and the top-level
 * `cache_control` moves a second breakpoint to the end of each request's history.
 */
export function sessionRequest(
  config: ClaudeAiConfig,
  spec: AgentSessionSpec
): Omit<BetaMessageStreamParams, 'messages'> {
  return {
    model: config.model,
    max_tokens: MAX_TOKENS,
    betas: [COMPACTION_BETA],
    system: [{ type: 'text', text: spec.instructions, cache_control: { type: 'ephemeral' } }],
    tools: spec.toolAccess.tools.map(toClaudeTool),
    thinking: { type: 'adaptive' },
    output_config: { effort: config.effort },
    cache_control: { type: 'ephemeral' },
    context_management: {
      edits: [
        {
          type: 'compact_20260112',
          trigger: { type: 'input_tokens', value: COMPACTION_TRIGGER_TOKENS },
          instructions: COMPACTION_INSTRUCTIONS
        }
      ]
    }
  };
}

/**
 * One structured generation: the instructions as the system prompt and the schema as the output
 * format. Structured outputs accept only part of JSON Schema, so the SDK's transform moves the
 * constraints the API does not take (such as `minLength`) into descriptions; the adapter validates
 * the reply against the full zod schema afterwards.
 */
export function generateRequest<S extends z.ZodType>(
  config: ClaudeAiConfig,
  request: StructuredRequest<S>
): BetaMessageStreamParams {
  return {
    model: config.model,
    max_tokens: MAX_TOKENS,
    ...(request.instructions === undefined ? {} : { system: request.instructions }),
    messages: [{ role: 'user', content: request.input }],
    thinking: { type: 'adaptive' },
    output_config: {
      effort: config.effort,
      format: {
        type: 'json_schema',
        schema: transformJSONSchema(toJsonSchema(request.output, 'output'))
      }
    }
  };
}
