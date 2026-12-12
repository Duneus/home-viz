const nodeMajor = Number(process.versions.node.split('.')[0]);
if (nodeMajor < 24)
  throw new Error(
    `Node 24 required (found v${process.versions.node}). Run "source ~/.nvm/nvm.sh && nvm use" in the repo root.`,
  );

const { defineConfig } = await import('vitest/config');

export default defineConfig({
  test: { projects: ['packages/*/vitest.config.ts', 'apps/*/vitest.config.ts'] },
});
