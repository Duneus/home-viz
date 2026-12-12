import type { FromDetectionWorker, ToDetectionWorker } from '../detection/protocol';

declare const self: DedicatedWorkerGlobalScope;

/** WP-21 owns this file: fetch + decode the ROI, run `runDetection`, post progress and the result. */
self.onmessage = (event: MessageEvent<ToDetectionWorker>) => {
  const reply: FromDetectionWorker = {
    type: 'error',
    runId: event.data.runId,
    reason: 'internal',
    message: 'not implemented: detection.worker (WP-21)',
  };
  self.postMessage(reply);
};
