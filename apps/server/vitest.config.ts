import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Default `forks` pool: safest with the native better-sqlite3 module.
  test: { name: 'server', testTimeout: 30_000, environment: 'node', include: ['test/**/*.test.ts'], pool: 'forks' },
});
