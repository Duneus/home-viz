import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DETECTION_TIMEOUT_MS, DetectionHost } from '../../src/detection/workerHost';
import { asWorker, FakeWorker, resetWorkers, roomResult } from './support';

const request = (runId = 'run-1') => ({
  runId,
  rasterUrl: '/r.png',
  cmPerPx: 1,
  params: {
    roiPx: { x: 0, y: 0, width: 100, height: 100 },
    colorSamples: [],
    sensitivity: 0 as const,
    minThicknessCm: 5,
    maxThicknessCm: 50,
    style: 'auto' as const,
  },
  existing: { walls: [], openings: [] },
  wantMask: true,
});

const hostOf = (timeoutMs?: number) =>
  new DetectionHost({ createWorker: () => asWorker(new FakeWorker()), ...(timeoutMs ? { timeoutMs } : {}) });
const worker = (i = FakeWorker.instances.length - 1) => FakeWorker.instances[i] as FakeWorker;

beforeEach(resetWorkers);
afterEach(() => vi.useRealTimers());

describe('DetectionHost (A§7.10)', () => {
  it('posts the request, forwards progress and resolves with the result and the mask bitmap', async () => {
    const host = hostOf();
    const progress = vi.fn();
    const run = host.run(request(), progress);
    expect(worker().sent[0]).toMatchObject({ type: 'run', runId: 'run-1', rasterUrl: '/r.png', wantMask: true });

    worker().reply({ type: 'progress', runId: 'run-1', stage: 'binarize', fraction: 0.2 });
    expect(progress).toHaveBeenCalledWith({ stage: 'binarize', fraction: 0.2 });

    const bitmap = { close: vi.fn() } as unknown as ImageBitmap;
    const toWorld = { cmPerWorkPx: 1.5, originCm: { x: 0, y: 0 } };
    worker().reply({ type: 'result', runId: 'run-1', result: roomResult(), maskPreview: { bitmap, toWorld } });
    const outcome = await run.promise;
    expect(outcome.kind).toBe('done');
    if (outcome.kind === 'done') {
      expect(outcome.result.walls).toHaveLength(4);
      expect(outcome.maskPreview?.bitmap).toBe(bitmap);
    }
  });

  it('keeps the worker alive between runs (the decoded plan is cached in it)', async () => {
    const host = hostOf();
    const a = host.run(request('a'), () => {});
    worker().reply({ type: 'result', runId: 'a', result: roomResult(), maskPreview: null });
    await a.promise;
    host.run(request('b'), () => {});
    expect(FakeWorker.instances).toHaveLength(1);
    expect(worker().sent.map((m) => m.runId)).toEqual(['a', 'b']);
  });

  it('cancel terminates the worker, resolves cancelled, and the next run lazily spawns a fresh worker', async () => {
    const host = hostOf();
    const first = host.run(request('a'), () => {});
    const old = worker();
    first.cancel();
    expect(old.terminated).toBe(true);
    expect(await first.promise).toEqual({ kind: 'cancelled' });

    host.run(request('b'), () => {});
    expect(FakeWorker.instances).toHaveLength(2);
    expect(worker(1)).not.toBe(old);
    expect(worker(1).sent[0]?.runId).toBe('b');
  });

  it('a late answer of a cancelled run is ignored (and its mask bitmap released)', async () => {
    const host = hostOf();
    const first = host.run(request('a'), () => {});
    const old = worker();
    first.cancel();
    host.run(request('b'), () => {});
    const bitmap = { close: vi.fn() } as unknown as ImageBitmap;
    old.reply({
      type: 'result',
      runId: 'a',
      result: roomResult(),
      maskPreview: { bitmap, toWorld: { cmPerWorkPx: 1, originCm: { x: 0, y: 0 } } },
    });
    expect(await first.promise).toEqual({ kind: 'cancelled' });
    expect(bitmap.close).not.toHaveBeenCalled(); // the old worker was dropped: its messages never even arrive
  });

  it('starting a run while one is active cancels the first', async () => {
    const host = hostOf();
    const first = host.run(request('a'), () => {});
    host.run(request('b'), () => {});
    expect(await first.promise).toEqual({ kind: 'cancelled' });
  });

  it('times out after 30 s: terminate, failed / timeout with suggestions', async () => {
    vi.useFakeTimers();
    const host = hostOf();
    expect(DETECTION_TIMEOUT_MS).toBe(30_000);
    const run = host.run(request(), () => {});
    const w = worker();
    await vi.advanceTimersByTimeAsync(30_001);
    const outcome = await run.promise;
    expect(w.terminated).toBe(true);
    expect(outcome.kind === 'done' && outcome.result).toMatchObject({
      outcome: 'failed',
      failureReason: 'timeout',
      walls: [],
    });
    if (outcome.kind === 'done') expect(outcome.result.suggestions).toContain('draw-manually');
  });

  it('onerror and messageerror resolve as a crash (never reject) and drop the worker', async () => {
    const host = hostOf();
    const run = host.run(request(), () => {});
    const w = worker();
    w.onerror?.(new Event('error'));
    const outcome = await run.promise;
    expect(outcome.kind === 'done' && outcome.result.failureReason).toBe('crash');
    expect(w.terminated).toBe(true);

    const run2 = host.run(request('b'), () => {});
    expect(FakeWorker.instances).toHaveLength(2);
    worker().onmessageerror?.(new Event('messageerror'));
    const outcome2 = await run2.promise;
    expect(outcome2.kind === 'done' && outcome2.result.failureReason).toBe('crash');
  });

  it('a worker "error" message becomes a failed result: raster-unreadable stays, anything else is a crash', async () => {
    const host = hostOf();
    const a = host.run(request('a'), () => {});
    worker().reply({ type: 'error', runId: 'a', reason: 'raster-unreadable', message: '404' });
    const outA = await a.promise;
    expect(outA.kind === 'done' && outA.result.failureReason).toBe('raster-unreadable');
    if (outA.kind === 'done') expect(outA.result.suggestions).toEqual(['draw-manually']);

    const b = host.run(request('b'), () => {});
    worker().reply({ type: 'error', runId: 'b', reason: 'internal', message: 'boom' });
    const outB = await b.promise;
    expect(outB.kind === 'done' && outB.result.failureReason).toBe('crash');
  });

  it('never rejects when the worker cannot even be created', async () => {
    const host = new DetectionHost({
      createWorker: () => {
        throw new Error('no workers here');
      },
    });
    const outcome = await host.run(request(), () => {}).promise;
    expect(outcome.kind === 'done' && outcome.result.failureReason).toBe('crash');
  });

  it('dispose terminates the worker and a running run resolves cancelled', async () => {
    const host = hostOf();
    const run = host.run(request(), () => {});
    const w = worker();
    host.dispose();
    expect(w.terminated).toBe(true);
    expect(await run.promise).toEqual({ kind: 'cancelled' });
  });
});
