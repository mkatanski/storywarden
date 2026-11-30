import type {
  ResponseCompactionItem,
  ResponseCreateParamsNonStreaming,
  ResponseFunctionToolCall,
  ResponseOutputItem,
  ResponseOutputMessage,
  ResponseReasoningItem
} from 'openai/resources/responses/responses';
import { vi } from 'vitest';
import type {
  CreateOpenAiClient,
  OpenAiResponse,
  OpenAiResponsesClient
} from '../ai-providers/adapters/openai/openai-client';

/** A fake Responses API client that answers each request with the next scripted response. */
export function fakeOpenAiClient(...replies: (OpenAiResponse | Error)[]) {
  const create = vi.fn<OpenAiResponsesClient['create']>(() => {
    const reply = replies.shift();

    if (reply === undefined) {
      return Promise.reject(new Error('The fake OpenAI client has no response left'));
    }

    return reply instanceof Error ? Promise.reject(reply) : Promise.resolve(reply);
  });
  const createClient = vi.fn<CreateOpenAiClient>(() => ({ create }));

  return {
    createClient,
    /** Every request body sent, in order. */
    requests: (): ResponseCreateParamsNonStreaming[] => create.mock.calls.map(([body]) => body)
  };
}

export function completed(...output: ResponseOutputItem[]): OpenAiResponse {
  return { status: 'completed', error: null, incomplete_details: null, output };
}

export function message(text: string): ResponseOutputMessage {
  return {
    id: `msg_${text.length}`,
    type: 'message',
    role: 'assistant',
    status: 'completed',
    content: [{ type: 'output_text', text, annotations: [] }]
  };
}

export function refusal(text: string): ResponseOutputMessage {
  return { ...message(''), content: [{ type: 'refusal', refusal: text }] };
}

export function functionCall(
  callId: string,
  name: string,
  args: unknown
): ResponseFunctionToolCall {
  return {
    type: 'function_call',
    id: `fc_${callId}`,
    call_id: callId,
    name,
    arguments: typeof args === 'string' ? args : JSON.stringify(args)
  };
}

export function reasoning(id: string): ResponseReasoningItem {
  return { type: 'reasoning', id, summary: [], encrypted_content: `encrypted:${id}` };
}

export function compaction(id: string): ResponseCompactionItem {
  return { type: 'compaction', id, encrypted_content: `compacted:${id}` };
}
