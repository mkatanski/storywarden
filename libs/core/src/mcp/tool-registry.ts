import type { SessionContext } from '@storywarden/shared/domain';
import type { ToolContract } from './tool-contract';
import { toolsOf, type BoundTool, type ToolRegistryOptions } from './tool.decorator';

/**
 * A tool ready to call, bound to its tool-class instance; each call names its context, the session
 * for the contexts' tools (`C`).
 */
export type RegisteredTool<C = SessionContext> = ToolContract & {
  invoke(rawInput: unknown, context: C): Promise<Record<string, unknown>>;
};

/** A tool bound to the context of its calls as well, which every call passes on. */
export type SessionTool = ToolContract & {
  invoke(rawInput: unknown): Promise<Record<string, unknown>>;
};

/**
 * The registry's tools bound to the context of their calls, one session for the contexts' tools:
 * what a live session and the MCP server serve.
 */
export type SessionToolRegistry = {
  readonly tools: readonly SessionTool[];
  execute(name: string, input: unknown): Promise<Record<string, unknown>>;
};

/** The tools of a list of tool classes whose tools take `C` as the context of each call. */
export type ToolRegistry<C = SessionContext> = {
  readonly tools: readonly RegisteredTool<C>[];
  execute(name: string, input: unknown, context: C): Promise<Record<string, unknown>>;
  /**
   * The tools bound to `session`. Its `turn` is read where a tool reads it, so a session whose turn
   * is a getter hands each call the turn in progress at that moment.
   */
  forSession(session: C): SessionToolRegistry;
};

/** An instance of a tool class: a class whose tool methods carry `@Tool`. */
export type ToolProvider = object;

function toolsOfProvider(provider: ToolProvider): readonly BoundTool<unknown>[] {
  const tools = toolsOf(provider);

  if (tools.length === 0) {
    throw new Error(`Not a tool provider, it has no @Tool methods: ${provider.constructor.name}`);
  }

  return tools;
}

/**
 * Builds the registry over an ordered list of tool-class instances. Each instance contributes its
 * `@Tool` methods in declaration order, so the list's order is the registration order. Tool names
 * must be unique across the whole list, available or not; only the tools that are available with
 * `options` are listed and callable.
 *
 * Every tool of `providers` takes `C`, the session by default, as the context of its calls. An
 * instance does not show which context its tools take, so the caller names it; a list of tool
 * classes keeps to one kind of context, as play keeps the contexts' tool classes apart from its own.
 */
export function createToolRegistry<C = SessionContext>(
  providers: readonly ToolProvider[],
  options: ToolRegistryOptions
): ToolRegistry<C> {
  const candidates = providers.flatMap(toolsOfProvider);
  const names = new Set<string>();

  for (const tool of candidates) {
    if (names.has(tool.name)) {
      throw new Error(`Duplicate tool name: ${tool.name}`);
    }

    names.add(tool.name);
  }

  const tools = candidates
    .filter((tool) => tool.isAvailable(options))
    .map((tool): RegisteredTool<C> => ({
      name: tool.name,
      description: tool.description,
      input: tool.input,
      output: tool.output,
      readOnly: tool.readOnly,
      invoke: (rawInput, context) => tool.invoke(rawInput, context)
    }));
  const toolsByName = new Map(tools.map((tool) => [tool.name, tool]));

  async function execute(name: string, input: unknown, context: C) {
    const tool = toolsByName.get(name);

    if (!tool) {
      throw new Error(`Unknown tool: ${name}`);
    }

    return tool.invoke(input, context);
  }

  return {
    tools,
    execute,
    forSession(session) {
      return {
        tools: tools.map((tool): SessionTool => ({
          name: tool.name,
          description: tool.description,
          input: tool.input,
          output: tool.output,
          readOnly: tool.readOnly,
          invoke: (rawInput) => tool.invoke(rawInput, session)
        })),
        execute: (name, input) => execute(name, input, session)
      };
    }
  };
}
