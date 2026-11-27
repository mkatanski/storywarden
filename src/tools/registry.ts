import type { ToolContext } from './context.js';
import { isDefinedTool, type DefinedTool } from './define-tool.js';
import type { ToolContract } from './tool-contract.js';
import { toolsOf, type BoundTool } from './tool-decorator.js';

/** A tool ready to call: bound to its tool-class instance, or to the registry's `ToolContext`. */
export type RegisteredTool = ToolContract & {
  invoke(rawInput: unknown): Promise<Record<string, unknown>>;
};

export type ToolRegistry = {
  readonly tools: readonly RegisteredTool[];
  execute(name: string, input: unknown): Promise<unknown>;
};

/** An instance of a tool class: a class whose tool methods carry `@Tool`. */
export type ToolProvider = object;

/**
 * One entry of the ordered tool table: a tool-class instance, which brings all of its `@Tool`
 * methods, or one `defineTool` tool of an area that is not a tool class yet.
 */
export type ToolTableEntry = ToolProvider | DefinedTool;

function bindDefinedTool(tool: DefinedTool, ctx: ToolContext | undefined): BoundTool {
  if (!ctx) {
    throw new Error(`Tool ${tool.name} is defined with defineTool and needs a ToolContext`);
  }

  return {
    name: tool.name,
    description: tool.description,
    input: tool.input,
    output: tool.output,
    isAvailable: () => tool.isAvailable(ctx),
    invoke: (rawInput) => tool.invoke(rawInput, ctx)
  };
}

function toolsOfEntry(entry: ToolTableEntry, ctx: ToolContext | undefined): readonly BoundTool[] {
  if (isDefinedTool(entry)) {
    return [bindDefinedTool(entry, ctx)];
  }

  const tools = toolsOf(entry);

  if (tools.length === 0) {
    throw new Error(`Not a tool provider, it has no @Tool methods: ${entry.constructor.name}`);
  }

  return tools;
}

/**
 * Builds the registry of an ordered tool table. Each tool-class instance contributes its `@Tool`
 * methods in declaration order, and each `defineTool` tool is bound to `ctx`, which only those
 * tools need. Tool names must be unique across the whole table, available or not; only the tools
 * whose `isAvailable` is true are listed and callable.
 */
export function createToolRegistry(
  table: readonly ToolTableEntry[],
  ctx?: ToolContext
): ToolRegistry {
  const candidates = table.flatMap((entry) => toolsOfEntry(entry, ctx));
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
