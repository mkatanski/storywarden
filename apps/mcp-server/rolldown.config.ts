import packageJson from './package.json' with { type: 'json' };
import { defineAppBundle } from '../../tools/build/app-bundle.js';

export default defineAppBundle({
  input: '../../src/apps/mcp-server/main.ts',
  // Codex starts this server for every GM thread, so the bundle includes its packages to start
  // fast. Only these stay imports: better-sqlite3 is a native addon, and the Codex SDK finds its
  // own binary next to itself.
  external: Object.keys(packageJson.dependencies)
});
