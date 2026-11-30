import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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

/** The workspace's packages as installed, where the build reads the packages rolldown embeds. */
const NODE_MODULES = fileURLToPath(new URL('../../../../node_modules/', import.meta.url));

/** The package of a virtual module, by its id after the `\0`. */
function embeddedPackageOf(id: string): BundledPackage {
  const helper = /^((?:@[^+/]+\+)?[^@/]+)@[^/]+\//.exec(id);
  const name = id.startsWith('rolldown/') ? 'rolldown' : helper?.[1].replace('+', '/');

  if (name === undefined) {
    throw new Error(`The bundle includes the virtual module \\0${id}, whose package is unknown.`);
  }

  return { name, folder: path.join(NODE_MODULES, name) };
}

/**
 * The packages whose code rolldown writes into the chunks itself, which no source map names: it
 * marks each such module with a comment, `// \0<id>`. `\0rolldown/runtime.js` is rolldown's own
 * runtime; a helper it embeds from a package names that package and its version, with `+` for the
 * scope's `/`, as `\0@oxc-project+runtime@0.160.0/helpers/esm/decorate.js` does.
 */
export function embeddedPackages(): BundledPackage[] {
  const ids = readdirSync(BUNDLE_DIR)
    .filter((file) => file.endsWith('.js'))
    .flatMap((chunk) =>
      Array.from(
        readFileSync(path.join(BUNDLE_DIR, chunk), 'utf8').matchAll(/^\/\/ \\0(\S+)$/gm),
        ([, id]) => id
      )
    );
  const packages = new Map(ids.map(embeddedPackageOf).map((found) => [found.name, found]));

  return [...packages.values()].sort((a, b) => (a.name < b.name ? -1 : 1));
}
