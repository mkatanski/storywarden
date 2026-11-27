import type { ToolContract } from './tool-contract.js';
import { toolsOf, type BoundTool } from './tool-decorator.js';

/** A tool ready to call, bound to its tool-class instance. */
export type RegisteredTool = ToolContract & {
  invoke(rawInput: unknown): Promise<Record<string, unknown>>;
};

export type ToolRegistry = {
  readonly tools: readonly RegisteredTool[];
  execute(name: string, input: unknown): Promise<unknown>;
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
 * must be unique across the whole list, available or not; only the tools whose `isAvailable` is
 * true are listed and callable.
 */
export function createToolRegistry(providers: readonly ToolProvider[]): ToolRegistry {
  const candidates = providers.flatMap(toolsOfProvider);
  const names = new Set<string>();

  for (const tool of candidates) {
    if (names.has(tool.name)) {
      throw new Error(`Duplicate tool name: ${tool.name}`);
    }

    names.add(tool.name);
  }

  const tools = candidates
    .filter((tool) => tool.isAvailable())
    .map((tool): RegisteredTool => ({
      name: tool.name,
      description: tool.description,
      input: tool.input,
      output: tool.output,
      invoke: (rawInput) => tool.invoke(rawInput)
    }));
  const toolsByName = new Map(tools.map((tool) => [tool.name, tool]));

  return {
    tools,
    async execute(name, input) {
      const tool = toolsByName.get(name);

      if (!tool) {
        throw new Error(`Unknown tool: ${name}`);
      }

      return tool.invoke(input);
    }
  };
}
