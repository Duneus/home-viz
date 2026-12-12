import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Default environment is node; component files (*.dom.test.tsx) start with `// @vitest-environment jsdom`.
export default defineConfig({
  plugins: [react()],
  test: {
    name: 'web',
    environment: 'node',
    include: ['test/**/*.test.{ts,tsx}'],
    setupFiles: ['./test/setup.ts'],
  },
});
