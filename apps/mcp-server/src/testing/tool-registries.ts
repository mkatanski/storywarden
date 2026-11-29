import type { INestApplicationContext } from '@nestjs/common';
import type { CharacterRulesLookups } from '@storywarden/characters';
import type { SessionToolRegistry } from '@storywarden/core/mcp';
import type { McpServerProcessOptions } from '../mcp-server-args';
import { createMcpServer } from '../server';
import { SessionTools } from '../session-tools';

const openApps: INestApplicationContext[] = [];

/** What a spec starts the server with: its arguments, and the rules lookups it replaces. */
export type ToolRegistryOptions = McpServerProcessOptions & {
  characterRulesLookups?: CharacterRulesLookups;
};

/**
 * The registry the MCP server serves for `options`, from an application context of its own, without
 * connecting stdio. `closeToolRegistries` closes the context, also when opening the registry fails.
 */
export async function openToolRegistry({
  characterRulesLookups,
  ...args
}: ToolRegistryOptions): Promise<SessionToolRegistry> {
  const app = await createMcpServer(args, { characterRulesLookups });
  openApps.push(app);
  return app.get(SessionTools).open();
}

/** Closes every registry `openToolRegistry` opened for the current test; register it with `afterEach`. */
export async function closeToolRegistries() {
  await Promise.all(openApps.splice(0).map((app) => app.close()));
}
