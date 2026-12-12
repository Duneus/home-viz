import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.HVM_E2E_PORT ?? 5199);
// One temp data dir per run: the main process creates it, Playwright workers inherit the variable.
process.env.HVM_E2E_DATA_DIR ??= fs.mkdtempSync(path.join(os.tmpdir(), 'hvm-e2e-'));

export default defineConfig({
  testDir: path.join(import.meta.dirname, 'e2e/specs'),
  outputDir: path.join(import.meta.dirname, 'test-results'),
  fullyParallel: false,
  workers: 2,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: path.join(import.meta.dirname, 'playwright-report') }]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'pnpm --filter @hvm/server start:e2e',
    cwd: import.meta.dirname,
    url: `http://127.0.0.1:${PORT}/api/health`,
    reuseExistingServer: false,
    env: {
      HVM_PORT: String(PORT),
      HVM_SERVE_WEB: '1',
      HVM_DATA_DIR: process.env.HVM_E2E_DATA_DIR,
      HVM_LOG_LEVEL: 'warn',
    },
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] }, grepInvert: /@perf|@smoke/ },
    { name: 'webkit', use: { ...devices['Desktop Safari'] }, grep: /@smoke/ },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] }, grep: /@smoke/ },
    { name: 'chromium-gpu', use: { ...devices['Desktop Chrome'], headless: false }, grep: /@perf/ },
  ],
});
