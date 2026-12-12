import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseGroundTruth } from '../src/bench';
import { createImage } from '../src/synth/raster';
import { jpegRoundTrip } from '../tools/jpeg';
import { decodePng, encodePng } from '../tools/png-io';

const pkg = resolve(fileURLToPath(import.meta.url), '../..');
const tsx = (args: string[], env: Record<string, string> = {}) =>
  spawnSync(process.execPath, ['--import', 'tsx', ...args], {
    cwd: pkg,
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });

describe('tools', () => {
  it('PNG round trip is lossless', () => {
    const img = createImage(7, 5, [10, 200, 30]);
    img.data[0] = 99;
    expect(decodePng(encodePng(img))).toEqual(img);
  });

  it('JPEG q=60 round trip keeps size and roughly the content but is lossy', () => {
    const img = createImage(64, 64);
    for (let y = 20; y < 40; y++) for (let x = 10; x < 50; x++) img.data.set([30, 30, 30, 255], (y * 64 + x) * 4);
    const out = jpegRoundTrip(img);
    expect([out.width, out.height]).toEqual([64, 64]);
    expect(out.data[(30 * 64 + 30) * 4]).toBeLessThan(60);
    expect(out.data[(5 * 64 + 5) * 4]).toBeGreaterThan(240);
    expect(out.data).not.toEqual(img.data);
  });

  it('synth:dump writes a PNG and a valid ground-truth JSON next to it', () => {
    const out = mkdtempSync(join(tmpdir(), 'hvm-synth-'));
    const r = tsx(['tools/synth-dump.ts', '--variant', 'clean-filled', '--seed', '3', '--out', out]);
    expect(r.status).toBe(0);
    expect(readdirSync(out).sort()).toEqual(['clean-filled-3.json', 'clean-filled-3.png']);
    const truth = parseGroundTruth(JSON.parse(readFileSync(join(out, 'clean-filled-3.json'), 'utf8')));
    expect(truth.raster).toBe('clean-filled-3.png');
    const png = decodePng(readFileSync(join(out, 'clean-filled-3.png')));
    expect(png.width).toBe(truth.roiPx.width);
  }, 60_000);

  it('bench CLI: oracle passes (exit 0), broken fails (exit 1), real prints SOFT with an empty samples/plans', () => {
    const json = join(mkdtempSync(join(tmpdir(), 'hvm-bench-')), 'out.json');
    const ok = tsx(['tools/bench.ts', '--set', 'real', '--detector', 'oracle', '--json', json]);
    expect(ok.status).toBe(0);
    expect(ok.stdout).toContain('real-plan gate: SOFT (no samples)');
    expect(JSON.parse(readFileSync(json, 'utf8')).checks).toEqual([]);
    const bad = tsx(['tools/bench.ts', '--set', 'gated', '--detector', 'broken', '--json', json], {
      HVM_BENCH_TIME_FACTOR: '100',
    });
    expect(bad.status).toBe(1);
    expect(bad.stdout).toContain('hard gate failure');
  }, 180_000);
});
