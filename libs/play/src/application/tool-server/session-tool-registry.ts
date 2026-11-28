import { createDefaultAdvancementLookup } from '@storywarden/characters';
import { loadPinnedSystemModule, builtInAdvancementProviders } from '@storywarden/game-systems';
import type { McpServerProcessOptions } from './launch';
import { createPersistentToolRegistry, type SessionTools } from './persistent-tool-registry';

/**
 * The tools the MCP server process serves for one session: the persistent registry over the
 * campaign's data file, with the runtime support of the system module the campaign is pinned to.
 * The pinned module is loaded once, against the built-in provider registry, and handed on. The
 * process closes the returned tools when it stops serving them.
 */
export function openSessionToolRegistry(options: McpServerProcessOptions): Promise<SessionTools> {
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
