import OpenAI from 'openai';
import type {
  Response,
  ResponseCreateParamsNonStreaming
} from 'openai/resources/responses/responses';
import type { OpenAiConfig } from '../../../ai/openai-config';

/** The parts of a Responses API response the adapter reads. */
export type OpenAiResponse = Pick<Response, 'status' | 'error' | 'incomplete_details' | 'output'>;

/** The one call the adapter makes: a non-streaming `POST /v1/responses`. */
export type OpenAiResponsesClient = {
  create(body: ResponseCreateParamsNonStreaming): Promise<OpenAiResponse>;
};

/** Creates the Responses API client; specs pass a fake one. `createOpenAiClient` is the real one. */
export type CreateOpenAiClient = (config: OpenAiConfig) => OpenAiResponsesClient;

/**
 * The official SDK's client with the configured key, and its default retries and timeout. The
 * SDK would otherwise read its base URL, organization and project from `process.env` and log
 * through `console`: the nulls keep the API's defaults instead, so the client is configured by
 * `config` alone, and logging is off, so the SDK never writes into the TUI's terminal.
 */
export const createOpenAiClient: CreateOpenAiClient = (config) =>
  new OpenAI({
    apiKey: config.apiKey,
    baseURL: null,
    organization: null,
    project: null,
    logLevel: 'off'
  }).responses;
