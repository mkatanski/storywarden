import { defineConfig } from 'vitest/config';

// Runs every project's specs in one Vitest process, for `npm run test:watch`. Nx runs each
// project's own config instead (`npm test`), and skips this file because it lists projects.
export default defineConfig({
  test: {
    projects: [
      'apps/*/vitest.config.mts',
      'libs/*/vitest.config.mts',
      'libs/plugins/*/vitest.config.mts',
      'tools/*/vitest.config.mts'
    ]
  }
});
