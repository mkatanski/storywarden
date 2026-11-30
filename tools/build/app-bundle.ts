import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { defineConfig, type Plugin, type RolldownOptions } from 'rolldown';
import { thirdPartyNotices } from './third-party-notices.ts';

/**
 * The migrations, which `libs/core/src/database/migration-runner.ts` reads from a folder next to
 * itself: one folder per migration in drizzle-kit's format, each with its `migration.sql`.
 */
const MIGRATIONS_DIR = new URL('../../libs/core/src/database/migrations/', import.meta.url);

/**
 * Emits each migration's `migration.sql` into `dist/migrations/<migration>/`. Bundled, the
 * database code's `import.meta.url` is the bundle's, so that is where it looks for them. The
 * snapshots next to them are drizzle-kit's, which nothing reads at run time.
 */
function copyMigrations(): Plugin {
  return {
    name: 'storywarden:copy-migrations',
    generateBundle() {
      for (const migration of readdirSync(MIGRATIONS_DIR)) {
        const sql = new URL(`${migration}/migration.sql`, MIGRATIONS_DIR);

        if (existsSync(sql)) {
          this.emitFile({
            type: 'asset',
            fileName: `migrations/${migration}/migration.sql`,
            source: readFileSync(sql)
          });
        }
      }
    }
  };
}

/**
 * The oldest Node every app runs on, as rolldown's target: the floor of `engines` in the root
 * `package.json`, so `>=24.15.0` gives `node24.15`. Claude Desktop runs the MCP server on the Node
 * of its Electron, Node 24, while development and CI run Node 26; the bundle lowers any syntax newer
 * than the floor, so code written on Node 26 still loads there. `nx.json` makes `engines` an input
 * of every `build`.
 */
function nodeTarget(): string {
  const { engines } = JSON.parse(
    readFileSync(new URL('../../package.json', import.meta.url), 'utf8')
  ) as { engines: { node: string } };
  const floor = /^>=(\d+)\.(\d+)\.\d+$/.exec(engines.node);

  if (!floor) {
    throw new Error(`engines.node must name a floor such as ">=24.15.0", not "${engines.node}".`);
  }

  return `node${floor[1]}.${floor[2]}`;
}

export type AppBundleOptions = {
  /** The app's entry, relative to the app's folder. */
  input: string;
  /** The packages the bundle imports at run time instead of including them. */
  external: readonly string[];
};

/**
 * The rolldown config of one app, which runs in the app's folder (`apps/<app>/`): one ESM bundle
 * in `dist/`, with the migrations next to it, and `THIRD_PARTY_NOTICES.md`, the notices of the npm
 * packages whose code it includes: every package the MCP server imports, and in every app the
 * runtime and helpers rolldown writes into it. Code the entry imports dynamically goes into a chunk
 * next to it, as the MCP server's does.
 */
export function defineAppBundle({ input, external }: AppBundleOptions): RolldownOptions {
  return defineConfig({
    input,
    platform: 'node',
    // Oxc compiles the app's code as its tsconfig says: legacy decorators with their metadata, and
    // the TUI's JSX.
    tsconfig: 'tsconfig.app.json',
    transform: { target: nodeTarget() },
    external: (id) =>
      external.some((dependency) => id === dependency || id.startsWith(`${dependency}/`)),
    plugins: [copyMigrations(), thirdPartyNotices()],
    output: {
      dir: 'dist',
      format: 'esm',
      sourcemap: true,
      cleanDir: true,
      // Bundling renames identifiers that collide across modules; keep each class's `name`, which
      // Nest reports and CQRS looks event handlers up by.
      keepNames: true
    }
  });
}
