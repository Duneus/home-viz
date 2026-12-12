import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Default environment is node; component files (*.dom.test.tsx) start with `// @vitest-environment jsdom`.
export default defineConfig({
  plugins: [react()],
  test: {
    name: 'web',
    // perf and fuzz tests are CPU-bound; the whole workspace runs in parallel, so allow headroom over the 5 s default
    testTimeout: 30_000,
    environment: 'node',
    include: ['test/**/*.test.{ts,tsx}'],
    setupFiles: ['./test/setup.ts'],
  },
});
