import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { BUILT_MCP_SERVER_ENTRY } from './mcp-stdio';

/**
 * The folder of the built server: its entry, the chunks the entry imports with their source maps,
 * the migrations, and the third-party notices of the npm packages it includes.
 */
export const BUNDLE_DIR = path.dirname(BUILT_MCP_SERVER_ENTRY);

const sourceMapSchema = z.object({ sources: z.array(z.string()) });

/**
 * The source of every module in the chunks, from their source maps, as a path relative to
 * `BUNDLE_DIR`. Rolldown writes a source map for every chunk with modules in it; a chunk of its own
 * helpers, which has no source, gets none.
 */
export function bundleSources(): string[] {
  return readdirSync(BUNDLE_DIR)
    .filter((file) => file.endsWith('.js.map'))
    .flatMap(
      (sourceMap) =>
        sourceMapSchema.parse(JSON.parse(readFileSync(path.join(BUNDLE_DIR, sourceMap), 'utf8')))
          .sources
    );
}

/** A bundled npm package: its name and its folder in the repository's `node_modules`. */
export type BundledPackage = { name: string; folder: string };

/** The npm package a source comes from, by the last `node_modules/` in its path. */
function packageOf(source: string): BundledPackage | undefined {
  const match = Array.from(source.matchAll(/node_modules\/((?:@[^/]+\/)?[^/]+)\//g)).at(-1);

  return match === undefined
    ? undefined
    : {
        name: match[1],
        folder: path.resolve(BUNDLE_DIR, source.slice(0, match.index + match[0].length))
      };
}

/**
 * Every npm package whose modules the chunks include, once each, sorted by folder. Read from the
 * source maps, so it does not depend on how the build finds the packages for its notices.
 */
export function bundledPackages(): BundledPackage[] {
  const packages = new Map<string, BundledPackage>();

  for (const found of bundleSources().map(packageOf)) {
    if (found !== undefined) {
      packages.set(found.folder, found);
    }
  }

  return [...packages.values()].sort((a, b) => (a.folder < b.folder ? -1 : 1));
}
