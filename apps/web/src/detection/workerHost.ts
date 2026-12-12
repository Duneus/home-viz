import type { DetectionResult, WorkToWorld } from '@hvm/detection';
import { notImplemented, type StageName } from '@hvm/domain';
import type { ToDetectionWorker } from './protocol';

const WP = 'WP-21';

export type DetectionRunOutcome =
  | {
      kind: 'done';
      result: Omit<DetectionResult, 'mask'>;
      maskPreview: { bitmap: ImageBitmap; toWorld: WorkToWorld } | null;
    }
  | { kind: 'cancelled' };

/**
 * Runs detection in a Worker. Cancel = worker.terminate() and a lazily spawned fresh worker; timeout 30 s;
 * worker `error` messages, onerror/messageerror and timeouts all resolve to kind 'done' with a synthetic failed
 * result. The promise NEVER rejects.
 */
export class DetectionHost {
  constructor(_opts: { createWorker: () => Worker; timeoutMs?: number /* 30_000 */ }) {
    notImplemented('DetectionHost', WP);
  }
  run(
    _req: Omit<ToDetectionWorker, 'type'>,
    _onProgress: (p: { stage: StageName; fraction: number }) => void,
  ): { promise: Promise<DetectionRunOutcome>; cancel(): void } {
    return notImplemented('DetectionHost.run', WP);
  }
}
