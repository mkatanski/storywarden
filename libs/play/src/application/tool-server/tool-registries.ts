import {
  createToolRegistry,
  type ToolRegistry,
  type ToolRegistryOptions
} from '@storywarden/core/mcp';

/** An instance of a tool class: a class whose tool methods carry `@Tool`. */
type ToolProvider = object;

/**
 * The tools of every context, one instance of each tool class in `TOOL_PROVIDERS` order, as
 * `PlayModule` resolves them from the application context. Every caller of a registry, the live
 * session and the MCP server process alike, gets it from here, so both serve the same tools in the
 * same order.
 */
export class ToolRegistries {
  constructor(private readonly tools: readonly ToolProvider[]) {}

  /** The registry over every tool, with only the tools that `options` make available. */
  create(options: ToolRegistryOptions): ToolRegistry {
    return createToolRegistry(this.tools, options);
  }
}
