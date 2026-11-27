import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    testTimeout: 20000,
    pool: 'forks',
    // One test file at a time until SW-100 makes the TUI tests wait for their frame under load.
    fileParallelism: false,
    // Nx forces colours in the tasks it runs; the TUI tests compare plain text.
    env: { FORCE_COLOR: '0' },
    coverage: {
      reporter: ['text']
    }
  }
});
