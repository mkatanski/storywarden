import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { defineConfig, type ViteUserConfig } from 'vitest/config';

function findWorkspaceRoot(from: string): string {
  let dir = from;
  while (!existsSync(path.join(dir, 'nx.json'))) {
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error(`No nx.json above ${from}`);
    dir = parent;
  }
  return dir;
}

/**
 * The settings every Vitest config shares: files run in parallel on two forked workers, a test times
 * out after 20 seconds, and `FORCE_COLOR` is `0`, because Nx forces colours in the tasks it runs and
 * the TUI specs compare plain text.
 */
export const SHARED_TEST_SETTINGS = {
  environment: 'node',
  testTimeout: 20000,
  pool: 'forks',
  maxWorkers: 2,
  env: { FORCE_COLOR: '0' }
} as const;

/**
 * The Vitest config of one project (`apps/<app>/`, `libs/<lib>/` or `tools/<tool>/`): its specs
 * sit next to the code in `src/`. `@nx/vitest` infers the project's `test` target (`e2e` for an
 * e2e project) from the config file that calls this, and runs it in the project's folder.
 */
export function defineProjectTests(projectRoot: string): ViteUserConfig {
  const { name } = JSON.parse(readFileSync(path.join(projectRoot, 'package.json'), 'utf8')) as {
    name: string;
  };

  const workspaceRoot = findWorkspaceRoot(projectRoot);

  return defineConfig({
    root: projectRoot,
    cacheDir: path.join(
      workspaceRoot,
      'node_modules/.vite',
      path.relative(workspaceRoot, projectRoot)
    ),
    test: {
      ...SHARED_TEST_SETTINGS,
      name,
      include: ['src/**/*.spec.{ts,tsx}'],
      coverage: {
        reporter: ['text']
      }
    }
  });
}
