import type * as z from 'zod';

/**
 * A tool the model may call, already bound to its context. The tool registry's `RegisteredTool`
 * fits it structurally, so the port does not depend on the registry in `../mcp/`.
 */
export type AgentTool = {
  readonly name: string;
  readonly description: string;
  readonly input: z.ZodObject;
  readonly output: z.ZodObject;
  invoke(rawInput: unknown): Promise<Record<string, unknown>>;
};

/** How the tools of one session reach the model: in process, already bound to the session. */
export type AgentToolAccess = {
  readonly tools: readonly AgentTool[];
};

export type AgentSessionSpec = {
  /** Stable instructions for the whole session (system or developer prompt). */
  readonly instructions: string;
  readonly toolAccess: AgentToolAccess;
};

/**
 * One agent conversation. The port never passes conversation history: a stateful runtime may keep
 * its own thread inside the session, and a stateless one sends each `run` on its own. Agents put
 * what the model must remember into each input.
 */
export type AgentSession = {
  /**
   * Sends one input, lets the model call tools, and returns its final text as is, possibly empty.
   * The agent decides what an empty reply means.
   */
  run(input: string): Promise<string>;
};

export type StructuredRequest<S extends z.ZodType> = {
  readonly instructions?: string;
  readonly input: string;
  readonly output: S;
};

/**
 * Runs agents on one AI provider. An abstract class, so it is also the token the application
 * context provides its runtime under (`AiModule`, `AgentRuntimeModule`). Adapters live in
 * `libs/core/src/ai-providers/adapters/<provider>/` and implement it.
 */
export abstract class AgentRuntime {
  /** Provider and model, for display (`LiveSession.model`). */
  abstract readonly description: { readonly provider: string; readonly model: string };
  abstract openSession(spec: AgentSessionSpec): AgentSession;
  /**
   * One-shot structured generation without tools. The adapter sends `request.output` to the
   * provider in its schema format, then reads the reply with `parseStructuredOutput`, or maps the
   * error its SDK throws for a bad reply to `StructuredOutputError`. A reply that is not JSON or
   * does not validate, or that the provider marks as unusable (a refusal, a cut-off), rejects with
   * `StructuredOutputError`; any other rejection (transport, API, auth) is the runtime's own
   * failure.
   */
  abstract generate<S extends z.ZodType>(request: StructuredRequest<S>): Promise<z.output<S>>;
}
