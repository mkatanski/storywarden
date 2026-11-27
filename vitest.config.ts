import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    // A worktree under .worktrees/ holds a second copy of every test.
    exclude: [...configDefaults.exclude, '.worktrees/**'],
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
