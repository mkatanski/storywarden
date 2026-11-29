import { APIConnectionError, APIConnectionTimeoutError, APIError } from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import { claudeApiError } from './api-errors';

const MODEL = 'claude-opus-5-5';

/** An HTTP error as the SDK builds it from a response: the subclass its status maps to. */
function httpError(status: number, type: string, message: string): APIError {
  return APIError.generate(
    status,
    { type: 'error', error: { type, message } },
    undefined,
    new Headers()
  );
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

describe('claudeApiError', () => {
  it.each([
    [
      httpError(401, 'authentication_error', 'invalid x-api-key'),
      'The Anthropic API rejected ANTHROPIC_API_KEY: invalid x-api-key'
    ],
    [
      httpError(402, 'billing_error', 'no payment method'),
      'The Anthropic account behind ANTHROPIC_API_KEY cannot pay for requests: no payment method'
    ],
    [
      httpError(403, 'permission_error', 'not allowed'),
      'ANTHROPIC_API_KEY may not make this request: not allowed'
    ],
    [
      httpError(404, 'not_found_error', `model: ${MODEL}`),
      `The Anthropic API does not offer the model "${MODEL}"; check ANTHROPIC_MODEL: model: ${MODEL}`
    ],
    [
      httpError(429, 'rate_limit_error', 'slow down'),
      'The Anthropic API rate limit was reached; wait a moment and try again: slow down'
    ],
    [
      httpError(529, 'overloaded_error', 'Overloaded'),
      'The Anthropic API is unavailable or overloaded; try again later: Overloaded'
    ],
    [
      httpError(500, 'api_error', 'Internal server error'),
      'The Anthropic API is unavailable or overloaded; try again later: Internal server error'
    ],
    [
      httpError(400, 'invalid_request_error', 'max_tokens: too large'),
      'The Anthropic API rejected the request (HTTP 400): max_tokens: too large'
    ],
    [new APIConnectionTimeoutError(), 'The Anthropic API did not answer in time; try again'],
    [new APIConnectionError({}), 'Could not reach the Anthropic API: Connection error.']
  ])('explains %s', (sdkError, message) => {
    const error = claudeApiError(sdkError, MODEL);

    expect(messageOf(error)).toBe(message);
    expect(error).toHaveProperty('cause', sdkError);
  });

  it('explains an error event in the middle of a stream by its type, since it has no status', () => {
    const streamError = (type: string, message: string) =>
      new APIError(
        undefined,
        { type: 'error', error: { type, message } },
        undefined,
        new Headers()
      );

    expect(messageOf(claudeApiError(streamError('overloaded_error', 'Overloaded'), MODEL))).toBe(
      'The Anthropic API is unavailable or overloaded; try again later: Overloaded'
    );
    expect(messageOf(claudeApiError(streamError('invalid_request_error', 'Bad'), MODEL))).toBe(
      'The Anthropic API rejected the request: Bad'
    );
  });

  it('returns an error that does not come from the SDK as it is', () => {
    const error = new Error('Disk full');

    expect(claudeApiError(error, MODEL)).toBe(error);
  });
});
