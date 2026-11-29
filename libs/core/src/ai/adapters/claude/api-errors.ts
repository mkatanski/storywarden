import {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError,
  AuthenticationError,
  InternalServerError,
  NotFoundError,
  PaymentRequiredError,
  PermissionDeniedError,
  RateLimitError
} from '@anthropic-ai/sdk';

type ApiErrorClass = abstract new (...args: never[]) => APIError;
type ApiErrorType = NonNullable<APIError['type']>;

/**
 * Matches an error of `errorClass`, or one with any of `types` in its body. An error event in the
 * middle of a stream arrives as a plain `APIError` with no status, so only its type tells what
 * went wrong.
 */
function isKind(errorClass: ApiErrorClass, ...types: ApiErrorType[]) {
  return (error: APIError) =>
    (error.type !== null && types.includes(error.type)) || error instanceof errorClass;
}

/**
 * What each kind of API failure means for the player, most specific first: a subclass comes before
 * its parent. The SDK has already retried what it retries (connection errors, 408, 409, 429, 5xx)
 * by the time one of these reaches the adapter.
 */
const API_ERROR_MESSAGES: readonly (readonly [
  (error: APIError) => boolean,
  (detail: string, model: string) => string
])[] = [
  [isKind(APIConnectionTimeoutError), () => 'The Anthropic API did not answer in time; try again'],
  [isKind(APIConnectionError), (detail) => `Could not reach the Anthropic API: ${detail}`],
  [
    isKind(AuthenticationError, 'authentication_error'),
    (detail) => `The Anthropic API rejected ANTHROPIC_API_KEY: ${detail}`
  ],
  [
    isKind(PaymentRequiredError, 'billing_error'),
    (detail) => `The Anthropic account behind ANTHROPIC_API_KEY cannot pay for requests: ${detail}`
  ],
  [
    isKind(PermissionDeniedError, 'permission_error'),
    (detail) => `ANTHROPIC_API_KEY may not make this request: ${detail}`
  ],
  [
    isKind(NotFoundError, 'not_found_error'),
    (detail, model) =>
      `The Anthropic API does not offer the model "${model}"; check ANTHROPIC_MODEL: ${detail}`
  ],
  [
    isKind(RateLimitError, 'rate_limit_error'),
    (detail) => `The Anthropic API rate limit was reached; wait a moment and try again: ${detail}`
  ],
  [
    isKind(InternalServerError, 'api_error', 'overloaded_error', 'timeout_error'),
    (detail) => `The Anthropic API is unavailable or overloaded; try again later: ${detail}`
  ]
];

function describeApiError(error: APIError, model: string): string {
  const detail = error.apiMessage ?? error.message;
  const entry = API_ERROR_MESSAGES.find(([matches]) => matches(error));

  if (entry) {
    return entry[1](detail, model);
  }

  const status = error.status === undefined ? '' : ` (HTTP ${String(error.status)})`;

  return `The Anthropic API rejected the request${status}: ${detail}`;
}

function isApiError(error: unknown): error is APIError {
  return error instanceof APIError;
}

/**
 * An error the Anthropic SDK threw, as an error whose message says what went wrong and which
 * setting to check, with the SDK's error as its `cause`. Any other error is returned as it is.
 */
export function claudeApiError(error: unknown, model: string): unknown {
  return isApiError(error) ? new Error(describeApiError(error, model), { cause: error }) : error;
}
