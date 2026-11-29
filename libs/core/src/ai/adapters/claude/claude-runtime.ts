import type * as z from 'zod';
import {
  AgentRuntime,
  type AgentSession,
  type AgentSessionSpec,
  type StructuredRequest
} from '../../agent-runtime.port';
import {
  createClaudeClient,
  sendMessage,
  type ClaudeClient,
  type CreateClaudeClient
} from './claude-client';
import { parseJsonReply, unfinishedReplyError } from './claude-reply';
import { generateRequest } from './claude-request';
import { openClaudeSession } from './claude-session';
import type { ClaudeAiConfig } from './config';

/**
 * The Claude adapter, on the Messages API with an Anthropic API key. A session calls its tools in
 * process (`toolAccess.tools`) and keeps its own conversation history; it needs no MCP server and
 * writes no files, so `toolAccess.mcpStdio` and `workDir` go unused. `generate` is one request
 * with a structured output format.
 */
export class ClaudeRuntime extends AgentRuntime {
  readonly description: { readonly provider: string; readonly model: string };
  private readonly client: ClaudeClient;

  constructor(
    private readonly config: ClaudeAiConfig,
    createClient: CreateClaudeClient = createClaudeClient
  ) {
    super();
    this.description = { provider: 'claude', model: config.model };
    this.client = createClient(config);
  }

  override openSession(spec: AgentSessionSpec): AgentSession {
    return openClaudeSession(this.client, this.config, spec);
  }

  override async generate<S extends z.ZodType>(
    request: StructuredRequest<S>
  ): Promise<z.output<S>> {
    const reply = await sendMessage(this.client, generateRequest(this.config, request));

    if (reply.stop_reason !== 'end_turn') {
      throw unfinishedReplyError(reply);
    }

    // A reply that does not match the schema rejects with the zod error, which the studio reads
    // as "no draft".
    return request.output.parse(parseJsonReply(reply));
  }
}
