import path from 'node:path';
import { defineConfig } from 'vitest/config';

/**
 * The specs of the build helpers in this folder. The folder is no Nx project of its own: its files
 * belong to the workspace root's project, whose `test` target runs this config.
 */
export default defineConfig({
  root: import.meta.dirname,
  cacheDir: path.join(import.meta.dirname, '../../node_modules/.vite/tools/build'),
  test: {
    name: 'tools/build',
    environment: 'node',
    include: ['*.spec.ts']
  }
});
