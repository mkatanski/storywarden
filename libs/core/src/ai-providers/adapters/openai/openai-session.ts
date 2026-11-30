import type {
  FunctionTool,
  ResponseFunctionToolCall,
  ResponseOutputItem
} from 'openai/resources/responses/responses';
import { callAgentTool } from '../../../ai/agent-tool-call';
import type { AgentSession, AgentSessionSpec, AgentTool } from '../../../ai/agent-runtime.port';
import type { OpenAiConfig } from '../../../ai/openai-config';
import type { OpenAiResponsesClient } from './openai-client';
import { createResponse, outputTextOf, unusableAnswerOf } from './openai-response';
import { toOpenAiSchema } from './openai-schema';
import { SessionHistory } from './session-history';

/**
 * The context size at which the API compacts a session's history. It keeps every request below
 * the 272k input tokens above which gpt-6.2-sol bills at the long-context rate, with room left for
 * the instructions, the tools, the turn's input and its output.
 */
export const COMPACT_THRESHOLD_TOKENS = 200_000;

/** How many rounds of tool calls one run may take before it stops without a reply. */
export const MAX_TOOL_ROUNDS = 50;

function toFunctionTool(tool: AgentTool): FunctionTool {
  const { schema, strict } = toOpenAiSchema(tool.input, 'input');

  return {
    type: 'function',
    name: tool.name,
    description: tool.description,
    parameters: schema,
    strict
  };
}

function isFunctionCall(item: ResponseOutputItem): item is ResponseFunctionToolCall {
  return item.type === 'function_call';
}

/** Runs one call the model asked for and returns what the model reads back: JSON either way. */
async function runToolCall(tools: readonly AgentTool[], call: ResponseFunctionToolCall) {
  let rawInput: unknown;

  try {
    rawInput = JSON.parse(call.arguments);
  } catch {
    return JSON.stringify({ error: `The arguments for ${call.name} are not valid JSON` });
  }

  const result = await callAgentTool(tools, call.name, rawInput);

  return JSON.stringify(result.ok ? result.output : { error: result.error });
}

/**
 * One GM session on the Responses API. Each run sends the whole history with the new input, runs
 * the tools the model calls in process, in the order it calls them, and sends their results back
 * until the model answers without calling a tool.
 */
export function openOpenAiSession(
  config: OpenAiConfig,
  client: OpenAiResponsesClient,
  spec: AgentSessionSpec
): AgentSession {
  const tools = spec.toolAccess.tools;
  const functionTools = tools.map(toFunctionTool);
  const history = new SessionHistory();

  const respond = () =>
    createResponse(client, {
      model: config.model,
      instructions: spec.instructions,
      input: history.toInput(),
      tools: functionTools,
      reasoning: { effort: config.reasoningEffort },
      store: false,
      include: ['reasoning.encrypted_content'],
      context_management: [{ type: 'compaction', compact_threshold: COMPACT_THRESHOLD_TOKENS }]
    });

  return {
    async run(input) {
      history.addUserInput(input);

      for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
        const response = await respond();
        const unusable = unusableAnswerOf(response);

        if (unusable) {
          throw new Error(unusable.message);
        }

        history.addModelOutput(response.output);

        const calls = response.output.filter(isFunctionCall);

        if (calls.length === 0) {
          return outputTextOf(response.output);
        }

        for (const call of calls) {
          history.addToolOutput(call.call_id, await runToolCall(tools, call));
        }
      }

      throw new Error(
        `The model was still calling tools after ${MAX_TOOL_ROUNDS} rounds, so the run stopped without a reply.`
      );
    }
  };
}
