import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// `HVM_PORT` moves the API proxy target together with the server (parallel agents run several instances, A§10.2).
const apiPort = process.env.HVM_PORT ?? '5174';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: { '/api': { target: `http://127.0.0.1:${apiPort}`, changeOrigin: false } },
  },
  worker: { format: 'es' },
  build: { target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 2000 },
});
