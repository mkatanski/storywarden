import path from 'node:path';
import { defineConfig } from 'vitest/config';
import { SHARED_TEST_SETTINGS } from './vitest-project.ts';

/**
 * The specs of the build helpers in this folder. The folder is no Nx project of its own: its files
 * belong to the workspace root's project, whose `test` target runs this config.
 */
export default defineConfig({
  root: import.meta.dirname,
  cacheDir: path.join(import.meta.dirname, '../../node_modules/.vite/tools/build'),
  test: {
    ...SHARED_TEST_SETTINGS,
    name: 'tools/build',
    include: ['*.spec.ts']
  }
});
