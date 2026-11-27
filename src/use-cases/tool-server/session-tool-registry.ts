import { createSystemRuntimeSupport } from '#composition/system-runtime-support.js';
import { loadPinnedSystemModule } from '#domains/game-system/index.js';
import type { ToolRegistry } from '#tools/registry.js';
import type { McpServerProcessOptions } from './launch.js';
import { createPersistentToolRegistry } from './persistent-tool-registry.js';

/**
 * The tools the MCP server process serves for one session: the persistent registry over the
 * campaign's data file, with the runtime support of the system module the campaign is pinned to.
 */
export function openSessionToolRegistry(options: McpServerProcessOptions): ToolRegistry {
  const system = loadPinnedSystemModule(
    options.systemsRoot,
    options.systemId,
    options.systemVersion
  );

  return createPersistentToolRegistry({
    ...options,
    ...createSystemRuntimeSupport(system)
  });
}
