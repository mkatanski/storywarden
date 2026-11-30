import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'vitest';
import { expect } from '@storywarden/shared/testing';
import { BUILT_MCP_SERVER_ENTRY } from './support/mcp-stdio';

/**
 * The server runs no GM, since the client's model is the GM, so it needs no AI provider adapter
 * and no provider SDK. Only an app whose sessions run the internal GM brings them in, through
 * `AiModule` in core's `/ai-providers`; together they would add over 2 MB to the bundle that the
 * Claude Desktop extension ships to every player. The first check covers every adapter, whatever
 * SDK it imports; the SDKs named here are also caught when something else imports them.
 */
const AI_PROVIDERS_FOLDER = 'libs/core/src/ai-providers/';
const PROVIDER_SDKS = ['@anthropic-ai/sdk', 'openai'];

/** The folder of the built server: its entry, the chunks the entry imports and their source maps. */
const BUNDLE_DIR = path.dirname(BUILT_MCP_SERVER_ENTRY);

const files = readdirSync(BUNDLE_DIR);

/** The chunks: the entry and the chunks it imports. */
const chunks = files.filter((file) => file.endsWith('.js'));

/**
 * The source of every module in the chunks, from their source maps. Rolldown writes one for every
 * chunk with modules in it; a chunk of its own helpers, which has no source, gets none.
 */
const sources = files
  .filter((file) => file.endsWith('.js.map'))
  .flatMap((sourceMap) => {
    const map = JSON.parse(readFileSync(path.join(BUNDLE_DIR, sourceMap), 'utf8')) as {
      sources: string[];
    };

    return map.sources;
  });

/** The npm package a bundled module comes from, by the last `node_modules/` in its source path. */
function packageOf(source: string): string | undefined {
  return [...source.matchAll(/node_modules\/((?:@[^/]+\/)?[^/]+)\//g)].at(-1)?.[1];
}

/** The npm packages whose modules the chunks include. */
function bundledPackages(): Set<string> {
  return new Set(sources.map(packageOf).filter((name) => name !== undefined));
}

/**
 * The packages the chunks still import at run time instead of including them: `from "x"`,
 * `import "x"`, `import("x")` and `require("x")`.
 */
function importedPackages(): Set<string> {
  const specifier =
    /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["']((?:@[^/"']+\/)?[^/"'.][^/"']*)/g;
  const packages = chunks.flatMap((chunk) =>
    [...readFileSync(path.join(BUNDLE_DIR, chunk), 'utf8').matchAll(specifier)].map(
      (match) => match[1]
    )
  );

  return new Set(packages);
}

describe('the MCP server bundle', () => {
  it("includes no module of core's /ai-providers: no provider adapter, adapter choice or AiModule", () => {
    // Core's SDK-free AI code is there, so the source maps were read.
    expect(sources).toEqual(
      expect.arrayContaining([expect.stringContaining('libs/core/src/ai/ai-config.ts')])
    );
    expect(sources.filter((source) => source.includes(AI_PROVIDERS_FOLDER))).toEqual([]);
  });

  it('includes no AI provider SDK', () => {
    const packages = bundledPackages();

    // The server's own packages are there, so their sources were read.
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
