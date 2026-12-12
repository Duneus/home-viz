import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { name: 'detection', environment: 'node', include: ['test/**/*.test.ts'] },
});
