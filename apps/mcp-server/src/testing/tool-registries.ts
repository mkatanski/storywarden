import type { INestApplicationContext } from '@nestjs/common';
import type { CharacterRulesLookups } from '@storywarden/characters';
import type { SessionToolRegistry } from '@storywarden/core/mcp';
import { HostToolRegistries } from '@storywarden/play';
import type { McpServerPaths } from '../mcp-server-args';
import { createMcpServer } from '../server';

const openApps: INestApplicationContext[] = [];

/** What a spec starts the server with: its paths, and the rules lookups it replaces. */
export type HostToolsOptions = McpServerPaths & {
  characterRulesLookups?: CharacterRulesLookups;
};

/**
 * The tools the MCP server serves one new client connection, from an application context of its
 * own, without connecting stdio. `closeToolRegistries` closes the context.
 */
export async function connectHostTools({
  characterRulesLookups,
  ...paths
}: HostToolsOptions): Promise<SessionToolRegistry> {
  const app = await createMcpServer(paths, { characterRulesLookups });
  openApps.push(app);
  return app.get(HostToolRegistries).connect();
}

/**
 * The tools of a connection that chose the campaign `campaignId` and opened its session, as a
 * client's model does before it plays: the campaign's open session, or its next one. The campaign
 * needs a playable character.
 */
export async function openSessionTools({
  campaignId,
  ...options
}: HostToolsOptions & { campaignId: string }): Promise<SessionToolRegistry> {
  const tools = await connectHostTools(options);
  await tools.execute('choose_campaign', { campaignId });
  await tools.execute('open_session', {});
  return tools;
}

/** Closes every context this file opened for the current test; register it with `afterEach`. */
export async function closeToolRegistries() {
  await Promise.all(openApps.splice(0).map((app) => app.close()));
}
