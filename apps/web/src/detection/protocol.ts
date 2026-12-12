import type { DetectionResult, WorkToWorld } from '@hvm/detection';
import type { DetectionParams, Opening, StageName, Wall } from '@hvm/domain';

export type ToDetectionWorker = {
  type: 'run';
  runId: string;
  rasterUrl: string; // worker fetches + decodes itself (R-15, §11.1)
  cmPerPx: number;
  params: DetectionParams;
  existing: { walls: Wall[]; openings: Opening[] }; // for the additive filter (R-20)
  wantMask: boolean;
};

export type FromDetectionWorker =
  | { type: 'progress'; runId: string; stage: StageName; fraction: number } // fraction of the whole run
  | {
      type: 'result';
      runId: string;
      result: Omit<DetectionResult, 'mask'>;
      /** Coloured RGBA built IN the worker (16 MP -> RGBA on main = 30-80 ms); transferred. */
      maskPreview: { bitmap: ImageBitmap; toWorld: WorkToWorld } | null;
    }
  | { type: 'error'; runId: string; reason: 'raster-unreadable' | 'internal'; message: string };
