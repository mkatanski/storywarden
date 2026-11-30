import Anthropic, { type ClientOptions } from '@anthropic-ai/sdk';
import type {
  BetaMessage,
  BetaMessageStreamParams
} from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { claudeApiError } from './api-errors';
import type { ClaudeAiConfig } from '../../../ai/claude-config';

/** The parts of a Messages API reply the adapter reads. */
export type ClaudeReply = Pick<BetaMessage, 'content' | 'stop_reason' | 'stop_details'>;

/** The one call the adapter makes to the Messages API; specs pass a fake one. */
export type ClaudeClient = {
  /** Sends one request and resolves to the complete reply. */
  createMessage(params: BetaMessageStreamParams): Promise<ClaudeReply>;
};

/** Creates the client for a config; `createClaudeClient` is the real one. */
export type CreateClaudeClient = (config: ClaudeAiConfig) => ClaudeClient;

/**
 * The real client, on the Anthropic SDK with the configured key and its default retries and
 * timeout. Every request streams: GM requests carry the whole session and leave room for thinking,
 * and a long request that does not stream risks the HTTP timeout. `fetch` replaces the network in
 * specs.
 *
 * With the key passed in, the SDK reads no other credential. It would still read its base URL and
 * webhook key from `process.env` and log through `console`: the nulls keep the API's defaults, so
 * the client is configured by `config` alone, and logging is off, so the SDK never writes into the
 * TUI's terminal. It still reads `ANTHROPIC_CUSTOM_HEADERS`, which it offers no option to skip.
 */
export function createClaudeClient(
  config: ClaudeAiConfig,
  options: Pick<ClientOptions, 'fetch'> = {}
): ClaudeClient {
  const anthropic = new Anthropic({
    ...options,
    apiKey: config.apiKey,
    baseURL: null,
    webhookKey: null,
    logLevel: 'off'
  });

  return {
    createMessage: (params) => anthropic.beta.messages.stream(params).finalMessage()
  };
}

/** Sends one request through `client`; an error of the SDK comes back with a clear message. */
export async function sendMessage(
  client: ClaudeClient,
  params: BetaMessageStreamParams
): Promise<ClaudeReply> {
  try {
    return await client.createMessage(params);
  } catch (error) {
    throw claudeApiError(error, params.model);
  }
}
