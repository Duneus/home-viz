import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { resolveConfig } from '../src/config';

describe('scaffold server', () => {
  const appPromise = buildApp({ dataDir: '/tmp/hvm-test' });
  afterAll(async () => (await appPromise).close());

  it('answers /api/health', async () => {
    const res = await (await appPromise).inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true, version: '0.0.0', dataDir: '/tmp/hvm-test' });
  });

  it('resolves config from the environment', () => {
    expect(resolveConfig({})).toMatchObject({ port: 5174, serveWeb: false });
    expect(resolveConfig({ HVM_PORT: '5199', HVM_SERVE_WEB: '1', HVM_DATA_DIR: '/x' })).toMatchObject({
      port: 5199,
      serveWeb: true,
      dataDir: '/x',
    });
  });
});
