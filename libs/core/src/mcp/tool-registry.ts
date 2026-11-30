import type { SessionContext } from '@storywarden/shared/domain';
import type { ToolContract } from './tool-contract';
import {
  SESSION_TOOLS,
  type BoundTool,
  type ToolKind,
  type ToolRegistryOptions
} from './tool.decorator';

/**
 * A tool ready to call, bound to its tool-class instance; each call names its context, the session
 * for the contexts' tools (`C`). Its `invoke` is a function-typed property, as `BoundTool`'s is, so
 * a tool cannot be read as one of a broader context than it takes.
 */
export type RegisteredTool<C = SessionContext> = ToolContract & {
  readonly invoke: (rawInput: unknown, context: C) => Promise<Record<string, unknown>>;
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

/**
 * The tools of one kind (`ToolKind<C>`), whose tools take `C` as the context of each call. Every
 * member that takes `C` is a function-typed property, so a registry cannot be read as one of a
 * broader context than its tools take.
 */
export type ToolRegistry<C = SessionContext> = {
  readonly tools: readonly RegisteredTool<C>[];
  readonly execute: (name: string, input: unknown, context: C) => Promise<Record<string, unknown>>;
  /**
   * The tools bound to `context`, which every call passes on. A session's `turn` is read where a
   * tool reads it, so a session whose turn is a getter hands each call the turn in progress then.
   */
  readonly bind: (context: C) => SessionToolRegistry;
};

/** An instance of a tool class: a class whose tool methods carry its kind's decorator. */
export type ToolProvider = object;

function toolsOfProvider<C>(kind: ToolKind<C>, provider: ToolProvider): readonly BoundTool<C>[] {
  const tools = kind.toolsOf(provider);

  if (tools.length === 0) {
    throw new Error(
      `Not a tool provider, it has no @${kind.decoratorName} methods: ${provider.constructor.name}`
    );
  }

  return tools;
}

/**
 * Builds the registry of `kind` over an ordered list of tool-class instances. Each instance
 * contributes its tool methods of that kind in declaration order, so the list's order is the
 * registration order, and an instance without any is refused: a tool class of another kind is no
 * provider of this one. Tool names must be unique across the whole list, available or not; only
 * the tools that are available with `options` are listed and callable.
 */
export function createToolRegistryOf<C>(
  kind: ToolKind<C>,
  providers: readonly ToolProvider[],
  options: ToolRegistryOptions
): ToolRegistry<C> {
  const candidates = providers.flatMap((provider) => toolsOfProvider(kind, provider));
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
      destructive: tool.destructive,
      hidesResult: tool.hidesResult,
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
    bind(context) {
      return {
        tools: tools.map((tool): SessionTool => ({
          name: tool.name,
          description: tool.description,
          input: tool.input,
          output: tool.output,
          readOnly: tool.readOnly,
          destructive: tool.destructive,
          hidesResult: tool.hidesResult,
          invoke: (rawInput) => tool.invoke(rawInput, context)
        })),
        execute: (name, input) => execute(name, input, context)
      };
    }
  };
}

/** The registry over the contexts' tool classes, whose `@Tool` methods take the session. */
export function createToolRegistry(
  providers: readonly ToolProvider[],
  options: ToolRegistryOptions
): ToolRegistry {
  return createToolRegistryOf(SESSION_TOOLS, providers, options);
}
