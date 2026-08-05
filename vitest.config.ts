import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    globals: false,
    setupFiles: ['tests/setup.ts'],
    testTimeout: 15000,
    hookTimeout: 15000,
    // Integration tests share one Postgres instance and truncate tables between tests —
    // running test files serially avoids cross-file races on that shared state.
    fileParallelism: false,
  },
});
