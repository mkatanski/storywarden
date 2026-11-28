import type { McpServerProcessOptions } from './launch';
import { createPersistentToolRegistry, type SessionTools } from './persistent-tool-registry';

/**
 * The tools the MCP server process serves for one session: the persistent registry over the
 * campaign's data file, with the default advancement lookup of the module the campaign is pinned
 * to. The process closes the returned tools when it stops serving them.
 */
export function openSessionToolRegistry(options: McpServerProcessOptions): Promise<SessionTools> {
  return createPersistentToolRegistry({ ...options, defaultAdvancementLookup: true });
}
