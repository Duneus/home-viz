import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { name: 'detection', testTimeout: 30_000, environment: 'node', include: ['test/**/*.test.ts'] },
});
