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
import { toErrorMessage } from '@storywarden/shared/util';

// The SDK's messages start with the HTTP status, as in "429 You exceeded your current quota".
function describeApiError(error: unknown, model: string): string | undefined {
  if (error instanceof APIConnectionTimeoutError) {
    return 'The OpenAI API did not answer in time.';
  }

  if (error instanceof APIConnectionError) {
    return `Could not reach the OpenAI API: ${error.message}`;
  }

  if (error instanceof AuthenticationError) {
    return 'OpenAI rejected the API key. Check OPENAI_API_KEY.';
  }

  if (error instanceof PermissionDeniedError) {
    return `OpenAI denied access: ${error.message}. Check that the key's project may use ${model}.`;
  }

  if (error instanceof NotFoundError) {
    return `OpenAI does not serve the model ${model} to this key: ${error.message}. Check OPENAI_MODEL.`;
  }

  if (error instanceof RateLimitError) {
    return `OpenAI's rate limit or the account's quota is used up: ${error.message}`;
  }

  if (error instanceof BadRequestError) {
    return `OpenAI rejected the request: ${error.message}`;
  }

  if (error instanceof InternalServerError) {
    return `OpenAI failed with a server error: ${error.message}. Try again later.`;
  }

  if (error instanceof APIError) {
    return `OpenAI API error: ${error.message}`;
  }

  return undefined;
}

/**
 * The error to show for a failed API call: a message that names what the player can change, with
 * the SDK's error as its cause. The SDK has already retried what is worth retrying.
 */
export function toOpenAiError(error: unknown, model: string): Error {
  const message = describeApiError(error, model);

  if (message !== undefined) {
    return new Error(message, { cause: error });
  }

  return error instanceof Error ? error : new Error(toErrorMessage(error));
}
