import {
  APIConnectionError,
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
import type { OpenAiResponse } from './openai-client';
import type { OpenAiConfig } from './config';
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

  it('rejects a failed response with its error', async () => {
    await expect(
      runOnce(unanswered({ status: 'failed', error: { code: 'server_error', message: 'Boom' } }))
    ).rejects.toThrow('OpenAI could not generate a response: Boom');
  });

  it('rejects a response cut off at the output token limit or by the content filter', async () => {
    await expect(
      runOnce(
        unanswered({ status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } })
      )
    ).rejects.toThrow("OpenAI cut the response off at the model's output token limit.");
    await expect(
      generateOnce(
        unanswered({ status: 'incomplete', incomplete_details: { reason: 'content_filter' } })
      )
    ).rejects.toThrow("OpenAI's content filter stopped the response.");
  });

  it('rejects a refusal with its text, in a session and in a structured generation', async () => {
    await expect(runOnce(completed(refusal('I cannot help with that.')))).rejects.toThrow(
      'The model refused to answer: I cannot help with that.'
    );
    await expect(generateOnce(completed(refusal('No.')))).rejects.toThrow(
      'The model refused to answer: No.'
    );
  });

  it('answers a completed response', async () => {
    await expect(runOnce(completed(message('Fine.')))).resolves.toBe('Fine.');
  });

  it("never rejects generate with the errors agents read as a bad reply, a SyntaxError or zod's", async () => {
    const replies = [
      completed(refusal('No.')),
      unanswered({ status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } }),
      new RateLimitError(429, { message: 'Slow down' }, undefined, headers)
    ];

    for (const reply of replies) {
      const rejection: unknown = await generateOnce(reply).catch((reason: unknown) => reason);

      expect(rejection).toBeInstanceOf(Error);
      expect(rejection).not.toBeInstanceOf(SyntaxError);
      expect(rejection).not.toBeInstanceOf(z.ZodError);
    }
  });
});
