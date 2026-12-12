import type { DetectionResult, WorkToWorld } from '@hvm/detection';
import type { StageName } from '@hvm/domain';
import type { FromDetectionWorker, ToDetectionWorker } from './protocol';

export const DETECTION_TIMEOUT_MS = 30_000;

export type DetectionRunOutcome =
  | {
      kind: 'done';
      result: Omit<DetectionResult, 'mask'>;
      maskPreview: { bitmap: ImageBitmap; toWorld: WorkToWorld } | null;
    }
  | { kind: 'cancelled' };

type SyntheticReason = 'raster-unreadable' | 'crash' | 'timeout';

/** The `failed` result of a run that never produced one (worker error, crash, timeout): suggestions incl. manual. */
export function syntheticFailure(reason: SyntheticReason): Omit<DetectionResult, 'mask'> {
  return {
    outcome: 'failed',
    failureReason: reason,
    walls: [],
    openings: [],
    suggestions: reason === 'raster-unreadable' ? ['draw-manually'] : ['shrink-region', 'draw-manually'],
    stats: {
      coverage: 0,
      densityMPerM2: 0,
      largestCycleAreaM2: 0,
      typicalThicknessCm: 0,
      dominantAngleDeg: 0,
      binarization: 'otsu',
      overThickRemovedFraction: 0,
      droppedAsDuplicates: 0,
    },
    timingsMs: {},
  };
}

interface Active {
  runId: string;
  onProgress(p: { stage: StageName; fraction: number }): void;
  settle(outcome: DetectionRunOutcome): void;
  timer: ReturnType<typeof setTimeout> | null;
}

/**
 * Runs detection in a Worker (A§7.10). Cancel = `worker.terminate()` and a lazily spawned fresh worker; timeout 30 s;
 * worker `error` messages, onerror/messageerror and timeouts all resolve to kind 'done' with a synthetic failed
 * result. The promise NEVER rejects. One run at a time: starting a run cancels the previous one.
 */
export class DetectionHost {
  private worker: Worker | null = null;
  private active: Active | null = null;
  private readonly createWorker: () => Worker;
  private readonly timeoutMs: number;

  constructor(opts: { createWorker: () => Worker; timeoutMs?: number }) {
    this.createWorker = opts.createWorker;
    this.timeoutMs = opts.timeoutMs ?? DETECTION_TIMEOUT_MS;
  }

  run(
    req: Omit<ToDetectionWorker, 'type'>,
    onProgress: (p: { stage: StageName; fraction: number }) => void,
  ): { promise: Promise<DetectionRunOutcome>; cancel(): void } {
    if (this.active) this.finishCancelled(this.active);
    let settle: (outcome: DetectionRunOutcome) => void = () => {};
    const promise = new Promise<DetectionRunOutcome>((resolve) => {
      settle = resolve;
    });
    const active: Active = { runId: req.runId, onProgress, settle, timer: null };
    this.active = active;
    active.timer = setTimeout(() => this.finishFailed(active, 'timeout'), this.timeoutMs);
    try {
      const message: ToDetectionWorker = { type: 'run', ...req };
      this.ensureWorker().postMessage(message);
    } catch {
      // the worker could not be created or the request not cloned: the run ends as a crash, never as a throw
      queueMicrotask(() => this.finishFailed(active, 'crash'));
    }
    return { promise, cancel: () => this.finishCancelled(active) };
  }

  /** Terminates the worker (project closed). A running run resolves as cancelled. */
  dispose(): void {
    if (this.active) this.finishCancelled(this.active);
    this.dropWorker();
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const worker = this.createWorker();
    worker.onmessage = (event: MessageEvent<FromDetectionWorker>) => this.onMessage(worker, event.data);
    worker.onerror = () => this.onWorkerFailure(worker);
    worker.onmessageerror = () => this.onWorkerFailure(worker);
    this.worker = worker;
    return worker;
  }

  private dropWorker(): void {
    const worker = this.worker;
    this.worker = null;
    if (!worker) return;
    worker.onmessage = null;
    worker.onerror = null;
    worker.onmessageerror = null;
    worker.terminate();
  }

  private onWorkerFailure(worker: Worker): void {
    if (worker !== this.worker) return;
    const active = this.active;
    if (active) this.finishFailed(active, 'crash');
    else this.dropWorker();
  }

  private onMessage(worker: Worker, msg: FromDetectionWorker): void {
    if (worker !== this.worker) return;
    const active = this.active;
    if (!active || msg.runId !== active.runId) {
      if (msg.type === 'result') msg.maskPreview?.bitmap.close?.(); // a late answer of a superseded run
      return;
    }
    switch (msg.type) {
      case 'progress':
        active.onProgress({ stage: msg.stage, fraction: msg.fraction });
        return;
      case 'result':
        this.finish(active, { kind: 'done', result: msg.result, maskPreview: msg.maskPreview });
        return;
      case 'error':
        this.finish(active, {
          kind: 'done',
          result: syntheticFailure(msg.reason === 'raster-unreadable' ? 'raster-unreadable' : 'crash'),
          maskPreview: null,
        });
        return;
    }
  }

  private finish(active: Active, outcome: DetectionRunOutcome): void {
    if (this.active !== active) return;
    if (active.timer) clearTimeout(active.timer);
    this.active = null;
    active.settle(outcome);
  }

  private finishCancelled(active: Active): void {
    if (this.active !== active) return;
    this.dropWorker(); // the only way to stop a synchronous pipeline; the next run spawns a fresh worker
    this.finish(active, { kind: 'cancelled' });
  }

  private finishFailed(active: Active, reason: SyntheticReason): void {
    if (this.active !== active) return;
    this.dropWorker();
    this.finish(active, { kind: 'done', result: syntheticFailure(reason), maskPreview: null });
  }
}
