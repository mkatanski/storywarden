import type { SessionToolRegistry } from '@storywarden/core/mcp';
import {
  type PersistentToolRegistryOptions,
  type SessionTools
} from '../application/tool-server/persistent-tool-registry';
import { createPersistentToolRegistry } from '../tool-server.entry';

const openTools: SessionTools[] = [];

/**
 * The registry `createPersistentToolRegistry` serves for `options`, as the MCP server process
 * builds it. `closeToolRegistries` closes its application context.
 */
export async function openToolRegistry(
  options: PersistentToolRegistryOptions
): Promise<SessionToolRegistry> {
  const tools = await createPersistentToolRegistry(options);
  openTools.push(tools);
  return tools.registry;
}

/** Closes every registry `openToolRegistry` opened for the current test; register it with `afterEach`. */
export async function closeToolRegistries() {
  await Promise.all(openTools.splice(0).map((tools) => tools.close()));
}
