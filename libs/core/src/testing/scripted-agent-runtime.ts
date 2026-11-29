import type * as z from 'zod';
import {
  AgentRuntime,
  type AgentSession,
  type AgentSessionSpec,
  type StructuredRequest
} from '../ai/agent-runtime.port';
import { parseStructuredOutput } from '../ai/structured-output';

export type ScriptedToolCall = {
  name: string;
  arguments: Record<string, unknown>;
};

export type ScriptedToolCallRecord = ScriptedToolCall & { result: unknown };

/** What a scripted run sees: its input, the session it runs in, and that session's tools. */
export type ScriptedRunContext = {
  input: string;
  spec: AgentSessionSpec;
  /**
   * Calls one of the session's tools in process, records the call and returns its result. A
   * property rather than a method, so runs can destructure it.
   */
  callTool: (name: string, args: Record<string, unknown>) => Promise<Record<string, unknown>>;
};

/**
 * What the model does in one run: either the tools it calls, in order, and its final reply, or a
 * function of the run for tests that echo the input or throw.
 */
export type ScriptedRun =
  | {
      /** Text the input must contain, so a script that falls out of step fails loudly. */
      inputIncludes?: string[];
      toolCalls?: ScriptedToolCall[];
      reply: string;
    }
  | ((run: ScriptedRunContext) => string | Promise<string>);

export type ScriptedGenerateRequest = { instructions?: string; input: string };

/**
 * A `generate` reply scripted as the model's own text rather than a value, for a reply that is not
 * JSON. `rawReply` builds one.
 */
export class ScriptedRawReply {
  readonly text: string;

  constructor(text: string) {
    this.text = text;
  }
}

/** The model's reply to a `generate`, as text: queue it, or return it from `generate`. */
export function rawReply(text: string): ScriptedRawReply {
  return new ScriptedRawReply(text);
}

export type ScriptedAgentRuntimeOptions = {
  /** Answers every run once the queue is empty. */
  respond?: (run: ScriptedRunContext) => string | Promise<string>;
  /**
   * Answers every `generate` once the output queue is empty, with a value or a `rawReply`. A throw
   * is the runtime's own failure.
   */
  generate?: (request: ScriptedGenerateRequest) => unknown;
  model?: string;
};

export type ScriptedAgentRuntime = {
  runtime: AgentRuntime;
  /** Queues the next runs; each run, in any session, takes the oldest. */
  queueRuns(...runs: ScriptedRun[]): void;
  /** Queues the next `generate` outputs, values or `rawReply`s; each call takes the oldest. */
  queueOutputs(...outputs: unknown[]): void;
  /** Every session spec opened, in order. */
  sessions: AgentSessionSpec[];
  /** Every run input, across sessions, in order. */
  inputs: string[];
  /** Every tool call that returned, with the tool's result. */
  toolCalls: ScriptedToolCallRecord[];
  /** Every `generate` request, without its schema. */
  generateRequests: ScriptedGenerateRequest[];
  remainingRuns(): number;
};

type ScriptedRuntimeHandlers = {
  openSession(spec: AgentSessionSpec): AgentSession;
  generate<S extends z.ZodType>(request: StructuredRequest<S>): Promise<z.output<S>>;
};

/** The runtime `createScriptedAgentRuntime` hands out; the harness below scripts what it does. */
class ScriptedRuntime extends AgentRuntime {
  constructor(
    readonly description: { readonly provider: string; readonly model: string },
    private readonly handlers: ScriptedRuntimeHandlers
  ) {
    super();
  }

  override openSession(spec: AgentSessionSpec): AgentSession {
    return this.handlers.openSession(spec);
  }

  override generate<S extends z.ZodType>(request: StructuredRequest<S>): Promise<z.output<S>> {
    return this.handlers.generate(request);
  }
}

/**
 * An `AgentRuntime` with no model. Sessions replay queued runs and call their tools in process
 * through `spec.toolAccess.tools`; `generate` sends each queued output through
 * `parseStructuredOutput` as the JSON text a model would reply with (a `rawReply` as its own
 * text), so a reply that is not JSON or fails the schema rejects with `StructuredOutputError`, as
 * an adapter's does. An unscripted run or `generate` fails with the input in the error message.
 */
export function createScriptedAgentRuntime(
  options: ScriptedAgentRuntimeOptions = {}
): ScriptedAgentRuntime {
  const pendingRuns: ScriptedRun[] = [];
  const pendingOutputs: unknown[] = [];
  const sessions: AgentSessionSpec[] = [];
  const inputs: string[] = [];
  const toolCalls: ScriptedToolCallRecord[] = [];
  const generateRequests: ScriptedGenerateRequest[] = [];

  async function callTool(spec: AgentSessionSpec, name: string, args: Record<string, unknown>) {
    const tool = spec.toolAccess.tools.find((candidate) => candidate.name === name);

    if (!tool) {
      throw new Error(`Unknown tool: ${name}`);
    }

    const result = await tool.invoke(args);
    toolCalls.push({ name, arguments: args, result });

    return result;
  }

  async function run(spec: AgentSessionSpec, input: string): Promise<string> {
    inputs.push(input);

    const scripted = pendingRuns.shift() ?? options.respond;

    if (!scripted) {
      throw new Error(`Unscripted agent run for input:\n${input}`);
    }

    const context: ScriptedRunContext = {
      input,
      spec,
      callTool: (name, args) => callTool(spec, name, args)
    };

    if (typeof scripted === 'function') {
      return scripted(context);
    }

    const missing = (scripted.inputIncludes ?? []).filter((text) => !input.includes(text));

    if (missing.length > 0) {
      throw new Error(`Agent run input is missing ${JSON.stringify(missing)}:\n${input}`);
    }

    for (const call of scripted.toolCalls ?? []) {
      await context.callTool(call.name, call.arguments);
    }

    return scripted.reply;
  }

  function nextOutput(request: ScriptedGenerateRequest): unknown {
    if (pendingOutputs.length > 0) {
      return pendingOutputs.shift();
    }

    if (options.generate) {
      return options.generate(request);
    }

    throw new Error(`Unscripted generate for input:\n${request.input}`);
  }

  async function generate<S extends z.ZodType>(
    request: StructuredRequest<S>
  ): Promise<z.output<S>> {
    const recorded: ScriptedGenerateRequest =
      request.instructions === undefined
        ? { input: request.input }
        : { instructions: request.instructions, input: request.input };
    generateRequests.push(recorded);

    const value: unknown = await nextOutput(recorded);
    const text = value instanceof ScriptedRawReply ? value.text : JSON.stringify(value);

    return parseStructuredOutput(text, request.output);
  }

  const runtime = new ScriptedRuntime(
    { provider: 'scripted', model: options.model ?? 'scripted-model' },
    {
      openSession: (spec) => {
        sessions.push(spec);

        return { run: (input) => run(spec, input) };
      },
      generate
    }
  );

  return {
    runtime,
    queueRuns: (...runs) => {
      pendingRuns.push(...runs);
    },
    queueOutputs: (...outputs) => {
      pendingOutputs.push(...outputs);
    },
    sessions,
    inputs,
    toolCalls,
    generateRequests,
    remainingRuns: () => pendingRuns.length
  };
}
