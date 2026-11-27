import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    testTimeout: 20000,
    pool: 'forks',
    maxWorkers: 2,
    // Nx forces colours in the tasks it runs; the TUI tests compare plain text.
    env: { FORCE_COLOR: '0' },
    coverage: {
      reporter: ['text']
    }
  }
});
