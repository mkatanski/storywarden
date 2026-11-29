import type { SessionContext } from '@storywarden/shared/domain';
import type { ToolContract } from './tool-contract';
import { toolsOf, type BoundTool, type ToolRegistryOptions } from './tool.decorator';

/** A tool ready to call, bound to its tool-class instance; each call names its session. */
export type RegisteredTool = ToolContract & {
  invoke(rawInput: unknown, session: SessionContext): Promise<Record<string, unknown>>;
};

/** A tool bound to one session as well, which every call passes on. */
export type SessionTool = ToolContract & {
  invoke(rawInput: unknown): Promise<Record<string, unknown>>;
};

/** The registry's tools bound to one session: what a live session and the MCP server serve. */
export type SessionToolRegistry = {
  readonly tools: readonly SessionTool[];
  execute(name: string, input: unknown): Promise<unknown>;
};

export type ToolRegistry = {
  readonly tools: readonly RegisteredTool[];
  execute(name: string, input: unknown, session: SessionContext): Promise<unknown>;
  /**
   * The tools bound to `session`. Its `turn` is read where a tool reads it, so a session whose turn
   * is a getter hands each call the turn in progress at that moment.
   */
  forSession(session: SessionContext): SessionToolRegistry;
};

/** An instance of a tool class: a class whose tool methods carry `@Tool`. */
export type ToolProvider = object;

function toolsOfProvider(provider: ToolProvider): readonly BoundTool[] {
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
 */
export function createToolRegistry(
  providers: readonly ToolProvider[],
  options: ToolRegistryOptions
): ToolRegistry {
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
    .map((tool): RegisteredTool => ({
      name: tool.name,
      description: tool.description,
      input: tool.input,
      output: tool.output,
      readOnly: tool.readOnly,
      invoke: (rawInput, session) => tool.invoke(rawInput, session)
    }));
  const toolsByName = new Map(tools.map((tool) => [tool.name, tool]));

  async function execute(name: string, input: unknown, session: SessionContext) {
    const tool = toolsByName.get(name);

    if (!tool) {
      throw new Error(`Unknown tool: ${name}`);
    }

    return tool.invoke(input, session);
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
