import { fileURLToPath } from 'node:url';
import type { AppPaths } from '../application/api/app-paths.types';
import { REPO_SYSTEMS_ROOT } from '@storywarden/game-systems/testing';

/**
 * The MCP server bundle. The test target builds it first (`@storywarden/mcp-server:build`), so the
 * tests that launch the server run what Codex launches.
 */
export const BUILT_MCP_SERVER_ENTRY = fileURLToPath(
  new URL('../../../../apps/mcp-server/dist/main.js', import.meta.url)
);

/** The paths an app resolves from its bundle, for tests that run from the source tree. */
export const testAppPaths: AppPaths = {
  systemsRoot: REPO_SYSTEMS_ROOT,
  mcpServerEntry: BUILT_MCP_SERVER_ENTRY
};
