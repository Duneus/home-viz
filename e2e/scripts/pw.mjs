// Runs `playwright test` with the root config. pnpm appends `pnpm e2e -- <spec>` arguments after a literal `--`,
// which Playwright would treat as the end of its options and silently ignore the spec filter: drop it here.
import { spawnSync } from 'node:child_process';

const args = process.argv.slice(2).filter((arg, i, all) => !(arg === '--' && all.indexOf('--') === i));
const result = spawnSync('playwright', ['test', '--config', '../playwright.config.ts', ...args], {
  stdio: 'inherit',
});
process.exit(result.status ?? 1);
