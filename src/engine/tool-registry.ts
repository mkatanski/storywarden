import type { ToolRegistry } from '../tools/registry.js';

/** Every tool now lives in `src/tools/`; the legacy registry only answers unknown names. */
export function createLegacyToolRegistry() {
  return {
    execute(name: string): Promise<unknown> {
      return Promise.reject(new Error(`Unknown tool: ${name}`));
    }
  };
}

function isToolInputObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Temporary bridge while tools migrate into `src/tools/`: tools in the new registry run there,
 * every other name falls through to the legacy `switch`.
 */
export function bridgeToolRegistries(
  next: ToolRegistry,
  legacy: { execute(name: string, input: Record<string, unknown>): Promise<unknown> }
): ToolRegistry {
  const migratedNames = new Set(next.tools.map((tool) => tool.name));

  return {
    tools: next.tools,
    async execute(name, input) {
      if (migratedNames.has(name)) {
        return next.execute(name, input);
      }

      if (!isToolInputObject(input)) {
        throw new Error(`Invalid arguments for tool ${name}: expected an object`);
      }

      return legacy.execute(name, input);
    }
  };
}
