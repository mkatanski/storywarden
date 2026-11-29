import type * as z from 'zod';
import {
  AgentRuntime,
  type AgentSession,
  type AgentSessionSpec,
  type StructuredRequest
} from '../../agent-runtime.port';
import type { OpenAiConfig } from './config';
import {
  createOpenAiClient,
  type CreateOpenAiClient,
  type OpenAiResponsesClient
} from './openai-client';
import { generateWithOpenAi } from './openai-generate';
import { openOpenAiSession } from './openai-session';

/**
 * The OpenAI API adapter, on the Responses API of the official SDK. A session runs its tools in
 * process (`toolAccess.tools`; it ignores `mcpStdio`), keeps its history on our side and writes
 * nothing to `workDir`. `generate` uses structured outputs.
 */
export class OpenAiRuntime extends AgentRuntime {
  readonly description: { readonly provider: string; readonly model: string };
  private readonly client: OpenAiResponsesClient;

  constructor(
    private readonly config: OpenAiConfig,
    createClient: CreateOpenAiClient = createOpenAiClient
  ) {
    super();
    this.description = { provider: 'openai', model: config.model };
    this.client = createClient(config);
  }

  override openSession(spec: AgentSessionSpec): AgentSession {
    return openOpenAiSession(this.config, this.client, spec);
  }

  override generate<S extends z.ZodType>(request: StructuredRequest<S>): Promise<z.output<S>> {
    return generateWithOpenAi(this.config, this.client, request);
  }
}
