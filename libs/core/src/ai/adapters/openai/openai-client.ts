import OpenAI from 'openai';
import type {
  Response,
  ResponseCreateParamsNonStreaming
} from 'openai/resources/responses/responses';
import type { OpenAiConfig } from './config';

/** The parts of a Responses API response the adapter reads. */
export type OpenAiResponse = Pick<Response, 'status' | 'error' | 'incomplete_details' | 'output'>;

/** The one call the adapter makes: a non-streaming `POST /v1/responses`. */
export type OpenAiResponsesClient = {
  create(body: ResponseCreateParamsNonStreaming): Promise<OpenAiResponse>;
};

/** Creates the Responses API client; specs pass a fake one. `createOpenAiClient` is the real one. */
export type CreateOpenAiClient = (config: OpenAiConfig) => OpenAiResponsesClient;

/** The official SDK's client with the configured key, and its default retries and timeout. */
export const createOpenAiClient: CreateOpenAiClient = (config) =>
  new OpenAI({ apiKey: config.apiKey }).responses;
