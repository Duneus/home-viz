import type { ProjectDoc } from '@hvm/domain';
import type { SaveDocRequest, SaveDocResponse } from '@hvm/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AutosaveController } from '../src/store/autosave';
import type { SaveState } from '../src/store/store';
import { baseDoc } from './support/stubOps';

class HttpErr extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
  }
}

interface Harness {
  ctl: AutosaveController;
  edit(): void;
  calls: SaveDocRequest[];
  statuses: SaveState[];
  last(): SaveState;
  /** Next save outcomes, consumed in order; after they run out saves succeed. */
  script: ('ok' | 'hang' | 'defer' | 'network' | number)[];
  /** Resolves the oldest 'defer' request. */
  release(): void;
  rev(): number;
}

function harness(): Harness {
  let doc: ProjectDoc = baseDoc();
  let rev = 3;
  const calls: SaveDocRequest[] = [];
  const statuses: SaveState[] = [];
  const script: Harness['script'] = [];
  const deferred: (() => void)[] = [];
  const save = (req: SaveDocRequest, signal: AbortSignal): Promise<SaveDocResponse> => {
    calls.push(req);
    const outcome = script.shift() ?? 'ok';
    return new Promise((resolve, reject) => {
      if (outcome === 'ok') return resolve({ rev: req.baseRev + 1, updatedAt: 'x', overwroteNewer: false });
      if (outcome === 'defer')
        return void deferred.push(() => resolve({ rev: req.baseRev + 1, updatedAt: 'x', overwroteNewer: false }));
      if (outcome === 'network') return reject(new TypeError('Failed to fetch'));
      if (typeof outcome === 'number') return reject(new HttpErr(outcome));
      signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    });
  };
  const ctl = new AutosaveController({
    save,
    getDoc: () => doc,
    getRev: () => rev,
    setRev: (r) => {
      rev = r;
    },
    onStatus: (s) => statuses.push(s),
    now: () => Date.now(),
    setTimeout: ((fn: () => void, ms?: number) => globalThis.setTimeout(fn, ms)) as typeof setTimeout,
    clearTimeout: ((h: Parameters<typeof clearTimeout>[0]) => globalThis.clearTimeout(h)) as typeof clearTimeout,
  });
  return {
    ctl,
    edit() {
      doc = {
        ...doc,
        settings: { ...doc.settings, floorColor: `#${calls.length}${statuses.length}0000`.slice(0, 7).padEnd(7, '0') },
      };
      ctl.markDirty();
    },
    calls,
    statuses,
    last: () => statuses[statuses.length - 1] as SaveState,
    script,
    release: () => deferred.shift()?.(),
    rev: () => rev,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('AutosaveController', () => {
  it('saves 300 ms after the last change, sending the doc and baseRev, and tracks the new rev', async () => {
    const h = harness();
    h.edit();
    expect(h.last()).toMatchObject({ status: 'saving', dirty: true });
    await vi.advanceTimersByTimeAsync(299);
    expect(h.calls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(h.calls).toHaveLength(1);
    expect(h.calls[0]?.baseRev).toBe(3);
    expect(h.last()).toMatchObject({ status: 'saved', dirty: false, lastError: null });
    expect(h.last().lastSavedAt).not.toBeNull();
    expect(h.rev()).toBe(4);
    expect(h.ctl.hasUnsaved()).toBe(false);
  });

  it('a stream of changes saves at the 1 s max wait (R-02)', async () => {
    const h = harness();
    let firstCallAt: number | null = null;
    const t0 = Date.now();
    for (let t = 0; t < 30 && firstCallAt === null; t++) {
      h.edit(); // a change every 100 ms keeps resetting the 300 ms debounce
      await vi.advanceTimersByTimeAsync(100);
      if (h.calls.length > 0) firstCallAt = Date.now() - t0;
    }
    expect(firstCallAt).toBe(1000);
  });

  it('is single-flight: changes during a request send nothing until it ends', async () => {
    const h = harness();
    h.script.push('hang');
    h.edit();
    await vi.advanceTimersByTimeAsync(300);
    expect(h.calls).toHaveLength(1);
    h.edit();
    await vi.advanceTimersByTimeAsync(1500);
    expect(h.calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2500); // the 4 s request timeout aborts it
    expect(h.last().status).toBe('retrying');
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.calls).toHaveLength(2);
    expect(h.calls[1]?.doc).not.toBe(h.calls[0]?.doc); // the retry carries the latest doc
    expect(h.last().status).toBe('saved');
  });

  it('a change during a successful flight causes exactly one follow-up save of the latest doc', async () => {
    const h = harness();
    h.script.push('defer');
    h.edit();
    await vi.advanceTimersByTimeAsync(300);
    h.edit();
    h.release();
    await vi.advanceTimersByTimeAsync(0);
    expect(h.last()).toMatchObject({ status: 'saving', dirty: true });
    await vi.advanceTimersByTimeAsync(300);
    expect(h.calls).toHaveLength(2);
    expect(h.calls[1]?.baseRev).toBe(4); // the rev from the first response
    expect(h.last()).toMatchObject({ status: 'saved', dirty: false });
    await vi.advanceTimersByTimeAsync(5000);
    expect(h.calls).toHaveLength(2);
  });

  describe('error taxonomy (A§7.4)', () => {
    it('a timeout flips the indicator to retrying within 5 s of the change', async () => {
      const h = harness();
      h.script.push('hang');
      h.edit();
      await vi.advanceTimersByTimeAsync(4999);
      expect(h.last().status).toBe('retrying');
      expect(h.last().lastError).toMatch(/abort/i);
      expect(h.ctl.hasUnsaved()).toBe(true);
    });

    for (const status of [500, 502, 504]) {
      it(`${status} is retried with backoff and recovers`, async () => {
        const h = harness();
        h.script.push(status);
        h.edit();
        await vi.advanceTimersByTimeAsync(300);
        expect(h.last().status).toBe('retrying');
        await vi.advanceTimersByTimeAsync(1000);
        expect(h.calls).toHaveLength(2);
        expect(h.last()).toMatchObject({ status: 'saved', dirty: false });
      });
    }

    it('backs off 1, 2, 4, 8 s and then every 10 s, forever', async () => {
      const h = harness();
      h.script.push('network', 'network', 'network', 'network', 'network', 'network');
      h.edit();
      await vi.advanceTimersByTimeAsync(300);
      const at: number[] = [];
      let prev = h.calls.length;
      // 100 ms steps: the schedule is in whole seconds, and 40 000 single-ms steps time out under parallel load
      for (let ms = 100; ms <= 40_000; ms += 100) {
        await vi.advanceTimersByTimeAsync(100);
        if (h.calls.length !== prev) {
          at.push(ms);
          prev = h.calls.length;
        }
      }
      // gaps between attempts after the first one at t=300 ms
      expect(at.slice(0, 5)).toEqual([1000, 3000, 7000, 15_000, 25_000]);
      expect(at[5]).toBe(35_000);
      expect(h.last().status).toBe('saved'); // the 7th attempt succeeds
    });

    it('edits during retrying accumulate and the next attempt sends the latest doc', async () => {
      const h = harness();
      h.script.push('network');
      h.edit();
      await vi.advanceTimersByTimeAsync(300);
      h.edit();
      h.edit();
      expect(h.last().status).toBe('retrying');
      await vi.advanceTimersByTimeAsync(1000);
      expect(h.calls).toHaveLength(2);
      expect(h.calls[1]?.doc).not.toBe(h.calls[0]?.doc);
      expect(h.last().status).toBe('saved');
    });

    for (const status of [400, 413, 422, 415, 421]) {
      it(`${status} stops without auto-retry; the next change retries once`, async () => {
        const h = harness();
        h.script.push(status, status);
        h.edit();
        await vi.advanceTimersByTimeAsync(300);
        expect(h.last()).toMatchObject({ status: 'error', dirty: true, fatal: null });
        expect(h.last().lastError).toContain(String(status));
        await vi.advanceTimersByTimeAsync(60_000);
        expect(h.calls).toHaveLength(1);
        expect(h.ctl.hasUnsaved()).toBe(true);
        h.edit(); // retried once; fails again: error, no loop
        await vi.advanceTimersByTimeAsync(300);
        expect(h.calls).toHaveLength(2);
        expect(h.last().status).toBe('error');
        await vi.advanceTimersByTimeAsync(60_000);
        expect(h.calls).toHaveLength(2);
        h.edit(); // and the third change succeeds
        await vi.advanceTimersByTimeAsync(300);
        expect(h.last()).toMatchObject({ status: 'saved', dirty: false, lastError: null });
      });
    }

    it('404 is fatal: not-found, saving stops, later changes are ignored', async () => {
      const h = harness();
      h.script.push(404);
      h.edit();
      await vi.advanceTimersByTimeAsync(300);
      expect(h.last()).toMatchObject({ status: 'error', fatal: 'not-found' });
      h.edit();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(h.calls).toHaveLength(1);
      expect(h.last().fatal).toBe('not-found');
    });
  });

  describe('flushNow and hasUnsaved', () => {
    it('saves immediately and resolves once saved', async () => {
      const h = harness();
      h.edit();
      expect(h.ctl.hasUnsaved()).toBe(true);
      await h.ctl.flushNow();
      expect(h.calls).toHaveLength(1);
      expect(h.ctl.hasUnsaved()).toBe(false);
      await vi.advanceTimersByTimeAsync(5000);
      expect(h.calls).toHaveLength(1); // the pending debounce was cancelled
    });

    it('waits for a request in flight', async () => {
      const h = harness();
      h.script.push('hang');
      h.edit();
      await vi.advanceTimersByTimeAsync(300);
      const flushed = h.ctl.flushNow();
      await vi.advanceTimersByTimeAsync(4000);
      await expect(flushed).resolves.toBeUndefined(); // hang times out, the second attempt succeeds
      expect(h.ctl.hasUnsaved()).toBe(false);
    });

    it('rejects when the server is down, and in the error and 404 states', async () => {
      const h = harness();
      h.script.push('network', 'network', 'network');
      h.edit();
      await expect(h.ctl.flushNow()).rejects.toThrow();
      expect(h.ctl.hasUnsaved()).toBe(true);
      const e = harness();
      e.script.push(422, 422, 422);
      e.edit();
      await expect(e.ctl.flushNow()).rejects.toThrow(/422/);
      const nf = harness();
      nf.script.push(404);
      nf.edit();
      await expect(nf.ctl.flushNow()).rejects.toThrow(/404/);
    });

    it('resolves immediately when nothing is unsaved; dispose stops everything', async () => {
      const h = harness();
      await h.ctl.flushNow();
      expect(h.calls).toHaveLength(0);
      h.edit();
      h.ctl.dispose();
      await vi.advanceTimersByTimeAsync(5000);
      expect(h.calls).toHaveLength(0);
    });
  });
});
