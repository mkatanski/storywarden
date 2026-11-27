import { builtInAdvancementProviders } from '#composition/index.js';
import { createDefaultAdvancementLookup } from '#domains/actors/index.js';
import { loadPinnedSystemModule } from '#domains/game-system/index.js';
import type { ToolRegistry } from '#tools/registry.js';
import type { McpServerProcessOptions } from './launch.js';
import { createPersistentToolRegistry } from './persistent-tool-registry.js';

/**
 * The tools the MCP server process serves for one session: the persistent registry over the
 * campaign's data file, with the runtime support of the system module the campaign is pinned to.
 * The pinned module is loaded once, against the built-in provider registry, and handed on.
 */
export function openSessionToolRegistry(options: McpServerProcessOptions): ToolRegistry {
  const advancementProviders = builtInAdvancementProviders;
  const system = loadPinnedSystemModule(
    options.systemsRoot,
    options.systemId,
    options.systemVersion,
    advancementProviders
  );

  return createPersistentToolRegistry({
    ...options,
    advancementProviders,
    system,
    advancementDerivedStateLookup: createDefaultAdvancementLookup(system, advancementProviders)
  });
}
