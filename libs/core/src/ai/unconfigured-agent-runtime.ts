import type * as z from 'zod';
import { AI_PROVIDER_NOT_SET } from './ai-config';
import { AgentRuntime, type AgentSession } from './agent-runtime.port';

/**
 * The runtime of an application context that runs no GM: the MCP server's, whose client's model is
 * the GM, and the specs' that pass no scripted runtime. It needs no provider SDK. A session opens,
 * and every run and every generation rejects with `reason`: by default the error that says how to
 * choose a provider; the MCP server passes one that says it runs no GM of its own.
 */
export class UnconfiguredAgentRuntime extends AgentRuntime {
  readonly description = { provider: 'none', model: 'none' };

  constructor(private readonly reason: string = AI_PROVIDER_NOT_SET) {
    super();
  }

  override openSession(): AgentSession {
    return { run: () => Promise.reject(new Error(this.reason)) };
  }

  override generate<S extends z.ZodType>(): Promise<z.output<S>> {
    return Promise.reject(new Error(this.reason));
  }
}
