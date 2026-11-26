import type * as z from 'zod';
import type { ToolContext } from './context.js';
import type { Tool } from './define-tool.js';
import { toolTable } from './tool-table.js';

/** A tool bound to one `ToolContext`. */
export type RegisteredTool = {
  readonly name: string;
  readonly description: string;
  readonly input: z.ZodObject;
  readonly output: z.ZodObject;
  invoke(rawInput: unknown): Promise<Record<string, unknown>>;
};

export type ToolRegistry = {
  readonly tools: readonly RegisteredTool[];
  execute(name: string, input: unknown): Promise<unknown>;
};

export function createToolRegistry(
  ctx: ToolContext,
  table: readonly Tool[] = toolTable
): ToolRegistry {
  const names = new Set<string>();

  for (const tool of table) {
    if (names.has(tool.name)) {
      throw new Error(`Duplicate tool name: ${tool.name}`);
    }

    names.add(tool.name);
  }

  const tools = table
    .filter((tool) => tool.isAvailable(ctx))
    .map((tool): RegisteredTool => ({
      name: tool.name,
      description: tool.description,
      input: tool.input,
      output: tool.output,
      invoke: (rawInput) => tool.invoke(rawInput, ctx)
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
