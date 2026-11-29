import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { BUILT_MCP_SERVER_ENTRY } from './support/mcp-stdio';

/**
 * The AI provider SDKs. The server runs no GM, since the client's model is the GM, so it never
 * needs them; only an app whose sessions run the internal GM brings them in, through `AiModule`.
 * They would add over 2 MB to the bundle that the Claude Desktop extension ships to every player.
 */
const PROVIDER_SDKS = ['@anthropic-ai/sdk', 'openai'];

/** The folder of the built server: its entry, the chunks the entry imports and their source maps. */
const BUNDLE_DIR = path.dirname(BUILT_MCP_SERVER_ENTRY);

const files = readdirSync(BUNDLE_DIR);

/** The chunks: the entry and the chunks it imports. */
const chunks = files.filter((file) => file.endsWith('.js'));

/**
 * The chunks' source maps. Rolldown writes one for every chunk with modules in it; a chunk of its
 * own helpers, which has no source, gets none.
 */
const sourceMaps = files.filter((file) => file.endsWith('.js.map'));

/** The npm package a bundled module comes from, by the last `node_modules/` in its source path. */
function packageOf(source: string): string | undefined {
  return [...source.matchAll(/node_modules\/((?:@[^/]+\/)?[^/]+)\//g)].at(-1)?.[1];
}

/** The npm packages whose modules the chunks include, from their source maps. */
function bundledPackages(): Set<string> {
  const packages = sourceMaps.flatMap((sourceMap) => {
    const { sources } = JSON.parse(readFileSync(path.join(BUNDLE_DIR, sourceMap), 'utf8')) as {
      sources: string[];
    };

    return sources.map(packageOf).filter((name) => name !== undefined);
  });

  return new Set(packages);
}

/** The packages the chunks still import at run time instead of including them. */
function importedPackages(): Set<string> {
  const specifier =
    /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*)["']((?:@[^/"']+\/)?[^/"'.][^/"']*)/g;
  const packages = chunks.flatMap((chunk) =>
    [...readFileSync(path.join(BUNDLE_DIR, chunk), 'utf8').matchAll(specifier)].map(
      (match) => match[1]
    )
  );

  return new Set(packages);
}

describe('the MCP server bundle', () => {
  it('includes no AI provider SDK', () => {
    const packages = bundledPackages();

    // The server's own packages are there, so the source maps were read.
    expect([...packages]).toEqual(expect.arrayContaining(['@modelcontextprotocol/sdk', 'zod']));
    expect(PROVIDER_SDKS.filter((sdk) => packages.has(sdk))).toEqual([]);
  });

  it('imports no AI provider SDK at run time', () => {
    const packages = importedPackages();

    // The database driver is Node's own, so the imports were read.
    expect([...packages]).toContain('node:sqlite');
    expect(PROVIDER_SDKS.filter((sdk) => packages.has(sdk))).toEqual([]);
  });
});
