import type { ClientOptions } from '@anthropic-ai/sdk';
import type { BetaMessageStreamParams } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { createClaudeClient, sendMessage } from './claude-client';
import { ClaudeRuntime } from './claude-runtime';
import type { ClaudeAiConfig } from './config';

const config: ClaudeAiConfig = {
  provider: 'claude',
  apiKey: 'test-key',
  model: 'claude-opus-5-5',
  effort: 'medium'
};

const params: BetaMessageStreamParams = {
  model: 'claude-opus-5-5',
  max_tokens: 1024,
  betas: ['compact-2026-01-12'],
  messages: [{ role: 'user', content: 'Hello.' }]
};

/** The server-sent events of one streamed reply whose only content is `text`. */
function streamedReply(text: string): Response {
  const events = [
    {
      type: 'message_start',
      message: {
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: 'claude-opus-5-5',
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 1 }
      }
    },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
    { type: 'content_block_stop', index: 0 },
    {
      type: 'message_delta',
      delta: { stop_reason: 'end_turn', stop_sequence: null },
      usage: { output_tokens: 5 }
    },
    { type: 'message_stop' }
  ];
  const body = events
    .map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
    .join('');

  return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
}

/** A stand-in for the network that records each request and answers with `respond`. */
function fakeFetch(respond: () => Response) {
  const requests: { url: string; headers: Headers; body: unknown }[] = [];
  const fetch: NonNullable<ClientOptions['fetch']> = (url, init) => {
    requests.push({
      url: url instanceof Request ? url.url : url.toString(),
      headers: new Headers(init?.headers),
      body: JSON.parse(typeof init?.body === 'string' ? init.body : 'null')
    });

    return Promise.resolve(respond());
  };

  return { fetch, requests };
}

describe('createClaudeClient', () => {
  it('streams each request with the configured key and its beta headers, and resolves to the whole reply', async () => {
    const { fetch, requests } = fakeFetch(() => streamedReply('The bridge holds.'));

    const reply = await createClaudeClient(config, { fetch }).createMessage(params);

    expect(reply).toMatchObject({
      stop_reason: 'end_turn',
      content: [{ type: 'text', text: 'The bridge holds.' }]
    });
    expect(requests).toHaveLength(1);
    // The base URL is the API's own, whatever the environment says.
    expect(requests[0]?.url).toBe('https://api.anthropic.com/v1/messages?beta=true');
    // SDK 1.x sends an API key as a bearer token.
    expect(requests[0]?.headers.get('authorization')).toBe('Bearer test-key');
    expect(requests[0]?.headers.get('anthropic-beta')).toBe('compact-2026-01-12');
    expect(requests[0]?.body).toMatchObject({
      model: 'claude-opus-5-5',
      max_tokens: 1024,
      stream: true,
      messages: [{ role: 'user', content: 'Hello.' }]
    });
  });
});

describe('ClaudeRuntime on the real client', () => {
  it('puts every field of a session request on the wire, and its betas in the header', async () => {
    const { fetch, requests } = fakeFetch(() => streamedReply('Welcome.'));
    const runtime = new ClaudeRuntime(config, (runtimeConfig) =>
      createClaudeClient(runtimeConfig, { fetch })
    );

    await expect(
      runtime
        .openSession({ instructions: 'GM rules', toolAccess: { tools: [] }, workDir: '/unused' })
        .run('Hello.')
    ).resolves.toBe('Welcome.');

    expect(requests[0]?.headers.get('anthropic-beta')).toBe('compact-2026-01-12');
    expect(requests[0]?.body).toEqual({
      model: 'claude-opus-5-5',
      max_tokens: 64_000,
      stream: true,
      system: [{ type: 'text', text: 'GM rules', cache_control: { type: 'ephemeral' } }],
      tools: [],
      thinking: { type: 'adaptive' },
      output_config: { effort: 'medium' },
      cache_control: { type: 'ephemeral' },
      context_management: {
        edits: [
          {
            type: 'compact_20260112',
            trigger: { type: 'input_tokens', value: 150_000 },
            instructions: expect.stringContaining('<summary></summary>')
          }
        ]
      },
      messages: [{ role: 'user', content: 'Hello.' }]
    });
  });
});

describe('sendMessage', () => {
  it('rejects an error response with the clear message, not the raw SDK error', async () => {
    const { fetch } = fakeFetch(
      () =>
        new Response(
          JSON.stringify({
            type: 'error',
            error: { type: 'authentication_error', message: 'invalid x-api-key' }
          }),
          { status: 401, headers: { 'content-type': 'application/json' } }
        )
    );

    await expect(sendMessage(createClaudeClient(config, { fetch }), params)).rejects.toThrow(
      'The Anthropic API rejected ANTHROPIC_API_KEY: invalid x-api-key'
    );
  });
});
