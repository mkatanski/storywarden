import {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError,
  AuthenticationError,
  BadRequestError,
  InternalServerError,
  NotFoundError,
  PermissionDeniedError,
  RateLimitError
} from 'openai';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { completed, fakeOpenAiClient, message, refusal } from '../../../testing/fake-openai-client';
import { StructuredOutputError } from '../../structured-output';
import type { OpenAiConfig } from './config';
import type { OpenAiResponse } from './openai-client';
import { MAX_OUTPUT_TOKENS } from './openai-response';
import { OpenAiRuntime } from './openai-runtime';

const config: OpenAiConfig = {
  provider: 'openai',
  apiKey: 'sk-test',
  model: 'gpt-6.2-sol',
  reasoningEffort: 'medium'
};

const headers = new Headers();

function runOnce(reply: OpenAiResponse | Error) {
  const runtime = new OpenAiRuntime(config, fakeOpenAiClient(reply).createClient);

  return runtime
    .openSession({ instructions: 'GM rules', toolAccess: { tools: [] }, workDir: '/x' })
    .run('Go.');
}

function generateOnce(reply: OpenAiResponse | Error) {
  const runtime = new OpenAiRuntime(config, fakeOpenAiClient(reply).createClient);

  return runtime.generate({ input: 'x', output: z.object({ title: z.string() }) });
}

// Typed, so the table keeps each SDK error class instead of one inferred for all of them.
const API_ERRORS: readonly (readonly [Error, string])[] = [
  [
    new AuthenticationError(401, { message: 'Incorrect API key provided' }, undefined, headers),
    'OpenAI rejected the API key. Check OPENAI_API_KEY.'
  ],
  [
    new PermissionDeniedError(403, { message: 'Project has no access' }, undefined, headers),
    "OpenAI denied access: 403 Project has no access. Check that the key's project may use gpt-6.2-sol."
  ],
  [
    new NotFoundError(404, { message: 'The model does not exist' }, undefined, headers),
    'OpenAI does not serve the model gpt-6.2-sol to this key: 404 The model does not exist. Check OPENAI_MODEL.'
  ],
  [
    new RateLimitError(429, { message: 'You exceeded your current quota' }, undefined, headers),
    "OpenAI's rate limit or the account's quota is used up: 429 You exceeded your current quota"
  ],
  [
    new BadRequestError(400, { message: "Unsupported value: 'none'" }, undefined, headers),
    "OpenAI rejected the request: 400 Unsupported value: 'none'"
  ],
  [
    new InternalServerError(500, { message: 'Server error' }, undefined, headers),
    'OpenAI failed with a server error: 500 Server error. Try again later.'
  ],
  [
    new APIConnectionError({ message: 'Connection error.' }),
    'Could not reach the OpenAI API: Connection error.'
  ],
  // A subclass of APIConnectionError, so it must be told apart before its parent.
  [new APIConnectionTimeoutError(), 'The OpenAI API did not answer in time.'],
  [
    new APIError(418, { message: "I'm a teapot" }, undefined, headers),
    "OpenAI API error: 418 I'm a teapot"
  ]
];

describe('OpenAiRuntime API errors', () => {
  it.each(API_ERRORS)(
    'replaces the SDK error %s with a clear message and keeps it as the cause',
    async (error, text) => {
      const rejection: unknown = await runOnce(error).catch((reason: unknown) => reason);

      expect(rejection).toBeInstanceOf(Error);
      expect(rejection).toMatchObject({ message: text, cause: error });
    }
  );

  it('passes any other error through unchanged', async () => {
    const error = new Error('Socket closed');

    await expect(runOnce(error)).rejects.toBe(error);
  });
});

describe('OpenAiRuntime unanswered responses', () => {
  const unanswered = (response: Partial<OpenAiResponse>): OpenAiResponse => ({
    ...completed(),
    ...response
  });
  const cutOff = (reason: 'max_output_tokens' | 'content_filter', ...text: string[]) =>
    unanswered({
      status: 'incomplete',
      incomplete_details: { reason },
      output: text.map((part) => message(part))
    });
  const outputLimitText = `OpenAI cut the reply off at its output limit of ${String(MAX_OUTPUT_TOKENS)} tokens, reasoning included.`;

  it('rejects a reply cut off at the output limit with StructuredOutputError, naming the limit', async () => {
    const rejection: unknown = await generateOnce(cutOff('max_output_tokens', '{"title":')).catch(
      (reason: unknown) => reason
    );

    expect(rejection).toBeInstanceOf(StructuredOutputError);
    expect(rejection).toMatchObject({ message: outputLimitText, reply: '{"title":' });
  });

  it("rejects a stop by OpenAI's content filter with StructuredOutputError", async () => {
    await expect(generateOnce(cutOff('content_filter'))).rejects.toBeInstanceOf(
      StructuredOutputError
    );
    await expect(generateOnce(cutOff('content_filter'))).rejects.toThrow(
      "OpenAI's content filter stopped the reply."
    );
  });

  it('rejects a refusal with StructuredOutputError, keeping its text', async () => {
    const rejection: unknown = await generateOnce(completed(refusal('No.'))).catch(
      (reason: unknown) => reason
    );

    expect(rejection).toBeInstanceOf(StructuredOutputError);
    expect(rejection).toMatchObject({ message: 'The model refused to answer: No.', reply: 'No.' });
  });

  it('keeps a failed response and an API error out of StructuredOutputError', async () => {
    const failed = unanswered({
      status: 'failed',
      error: { code: 'server_error', message: 'Boom' }
    });

    await expect(generateOnce(failed)).rejects.toThrow(
      'OpenAI could not generate a response: Boom'
    );
    await expect(generateOnce(failed)).rejects.not.toBeInstanceOf(StructuredOutputError);
    await expect(
      generateOnce(new RateLimitError(429, { message: 'Slow down' }, undefined, headers))
    ).rejects.not.toBeInstanceOf(StructuredOutputError);
  });

  it('rejects every unanswered response in a session with a plain error', async () => {
    const cases: readonly (readonly [OpenAiResponse, string])[] = [
      [
        unanswered({ status: 'failed', error: { code: 'server_error', message: 'Boom' } }),
        'OpenAI could not generate a response: Boom'
      ],
      [cutOff('max_output_tokens'), outputLimitText],
      [cutOff('content_filter'), "OpenAI's content filter stopped the reply."],
      [
        completed(refusal('I cannot help with that.')),
        'The model refused to answer: I cannot help with that.'
      ]
    ];

    for (const [reply, text] of cases) {
      const rejection: unknown = await runOnce(reply).catch((reason: unknown) => reason);

      expect(rejection).toMatchObject({ message: text });
      expect(rejection).not.toBeInstanceOf(StructuredOutputError);
    }
  });

  it('answers a completed response', async () => {
    await expect(runOnce(completed(message('Fine.')))).resolves.toBe('Fine.');
  });
});
