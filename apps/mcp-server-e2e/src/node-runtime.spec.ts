import { spawnSync } from 'node:child_process';
import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { testAppPaths } from '@storywarden/play/testing';

/**
 * The built server checks the Node it runs on before it loads the code that imports node:sqlite.
 * Claude Desktop starts an extension on a system Node of any version once its built-in Node is
 * turned off, and a Node without node:sqlite would otherwise fail to load the bundle with a bare
 * "No such built-in module".
 */
describe('the MCP server process on a Node without node:sqlite', () => {
  it('stops at once with a message that names the Node version and the Claude Desktop setting', () => {
    // `--no-experimental-sqlite` takes node:sqlite away, as on a Node older than 22.13.
    const result = spawnSync(
      process.execPath,
      ['--no-experimental-sqlite', testAppPaths.mcpServerEntry, '--stdio'],
      { encoding: 'utf8', env: {}, timeout: 10_000 }
    );

    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe(
      `The Storywarden MCP server needs Node.js 24.15 or newer, with node:sqlite; this is Node.js ` +
        `${process.version}. In Claude Desktop, turn on "Use built-in Node.js for MCP" in ` +
        'Settings > Extensions > Advanced settings, or install a newer Node.js.\n'
    );
  });
});
