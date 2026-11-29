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

/** The same tools served by a separate stdio MCP process, for runtimes that only take MCP servers. */
export type McpStdioServer = {
  readonly name: string;
  readonly command: string;
  readonly args: readonly string[];
};

/**
 * How the tools of one session reach the model. A runtime uses whichever path it supports:
 * in-process `tools`, or the `mcpStdio` launch of a process that serves the same tools.
 */
export type AgentToolAccess = {
  readonly tools: readonly AgentTool[];
  readonly mcpStdio?: McpStdioServer;
};

export type AgentSessionSpec = {
  /** Stable instructions for the whole session (system or developer prompt). */
  readonly instructions: string;
  readonly toolAccess: AgentToolAccess;
  /**
   * The session's directory. The runtime shares it with the agent that opens the session, which
   * keeps files there that other processes read. A runtime keeps its own files in a subdirectory
   * of its own (the Codex adapter uses `codex/`): it writes nothing elsewhere in `workDir` and
   * gives the model no write access outside that subdirectory, so the model cannot change the
   * agent's files.
   */
  readonly workDir: string;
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
 * Runs agents on one AI provider. An abstract class, so it is also the token `AiModule` provides
 * the configured runtime under. Adapters live in `adapters/<provider>/` and implement it.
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
