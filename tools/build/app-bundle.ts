import { readdirSync, readFileSync } from 'node:fs';
import { defineConfig, type Plugin, type RolldownOptions } from 'rolldown';

/** The SQL migrations, which `libs/core/src/database/database.ts` reads from a folder next to itself. */
const MIGRATIONS_DIR = new URL('../../libs/core/src/database/migrations/', import.meta.url);

/**
 * Emits the migrations into `dist/migrations/`. Bundled, the database code's `import.meta.url` is
 * the bundle's, so that is where it looks for them.
 */
function copyMigrations(): Plugin {
  return {
    name: 'storywarden:copy-migrations',
    generateBundle() {
      for (const file of readdirSync(MIGRATIONS_DIR).filter((name) => name.endsWith('.sql'))) {
        this.emitFile({
          type: 'asset',
          fileName: `migrations/${file}`,
          source: readFileSync(new URL(file, MIGRATIONS_DIR))
        });
      }
    }
  };
}

export type AppBundleOptions = {
  /** The app's entry, relative to the app's folder. */
  input: string;
  /** The packages the bundle imports at run time instead of including them. */
  external: readonly string[];
};

/**
 * The rolldown config of one app, which runs in the app's folder (`apps/<app>/`): one ESM bundle
 * in `dist/`, with the migrations next to it.
 */
export function defineAppBundle({ input, external }: AppBundleOptions): RolldownOptions {
  return defineConfig({
    input,
    platform: 'node',
    // Oxc compiles the app's code as its tsconfig says: legacy decorators with their metadata, and
    // the TUI's JSX.
    tsconfig: 'tsconfig.app.json',
    external: (id) =>
      external.some((dependency) => id === dependency || id.startsWith(`${dependency}/`)),
    plugins: [copyMigrations()],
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
