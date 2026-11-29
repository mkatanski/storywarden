import { fileURLToPath } from 'node:url';

/**
 * The folder of the system modules installed with the app whose bundle is at `bundleUrl` (the
 * bundle's `import.meta.url`). The app passes its own location because a library cannot compute
 * one from its source file: bundling moves that file.
 *
 * The install layout is a contract: an app's bundle sits at
 * `<install root>/apps/<app>/dist/main.js` and the system modules at `<install root>/systems/`,
 * as in the workspace. A package with another layout does not use this function; it names the
 * folder itself. The Claude Desktop extension (SW-127), with `server/main.js` and `systems/` at
 * its root, passes `--systems-root ${__dirname}/systems` to the MCP server from its manifest.
 */
export function bundledSystemsRoot(bundleUrl: string): string {
  return fileURLToPath(new URL('../../../systems/', bundleUrl));
}
