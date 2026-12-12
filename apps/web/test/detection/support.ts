import type { DetectedWall, DetectionResult, SuggestedOpening } from '@hvm/detection';
import { DEFAULT_VIEW_STATE, type ProjectDoc } from '@hvm/domain';
import { fixtureDoc } from '@hvm/domain/testing';
import type { PlanFileDto } from '@hvm/shared';
import type { FromDetectionWorker, ToDetectionWorker } from '../../src/detection/protocol';
import { type AppStoreApi, createAppStore } from '../../src/store/store';

/** A Worker double: records what it is sent and lets the test answer, fail or time out. */
export class FakeWorker {
  static instances: FakeWorker[] = [];
  onmessage: ((e: MessageEvent<FromDetectionWorker>) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  onmessageerror: ((e: unknown) => void) | null = null;
  sent: ToDetectionWorker[] = [];
  terminated = false;

  constructor() {
    FakeWorker.instances.push(this);
  }
  postMessage(msg: ToDetectionWorker): void {
    this.sent.push(msg);
  }
  terminate(): void {
    this.terminated = true;
  }
  /** What the worker would post back. */
  reply(msg: FromDetectionWorker): void {
    this.onmessage?.({ data: msg } as MessageEvent<FromDetectionWorker>);
  }
  get lastRunId(): string {
    return this.sent[this.sent.length - 1]?.runId ?? '';
  }
}
export const asWorker = (w: FakeWorker): Worker => w as unknown as Worker;
export const resetWorkers = (): void => {
  FakeWorker.instances = [];
};

export const wallOf = (tempId: string, a: [number, number], b: [number, number], extra: Partial<DetectedWall> = {}) =>
  ({
    tempId,
    a: { x: a[0], y: a[1] },
    b: { x: b[0], y: b[1] },
    thicknessCm: 12,
    confidence: 0.9,
    danglingA: false,
    danglingB: false,
    ...extra,
  }) satisfies DetectedWall;

export const openingOf = (
  tempId: string,
  wallTempId: string,
  offsetCm: number,
  widthCm: number,
  guessedType: SuggestedOpening['guessedType'] = 'door',
): SuggestedOpening => ({ tempId, wallTempId, offsetCm, widthCm, guessedType });

/** A closed 400 x 300 cm room, 4 walls, with one low-confidence wall and one door; absolute world cm. */
export function roomResult(overrides: Partial<Omit<DetectionResult, 'mask'>> = {}): Omit<DetectionResult, 'mask'> {
  return {
    outcome: 'good',
    failureReason: null,
    walls: [
      wallOf('w0', [0, 0], [400, 0]),
      wallOf('w1', [400, 0], [400, 300], { confidence: 0.3 }),
      wallOf('w2', [400, 300], [0, 300]),
      wallOf('w3', [0, 300], [0, 0], { danglingB: true }),
    ],
    openings: [openingOf('o0', 'w0', 200, 90)],
    suggestions: [],
    stats: {
      coverage: 0.9,
      densityMPerM2: 1,
      largestCycleAreaM2: 12,
      typicalThicknessCm: 12,
      dominantAngleDeg: 3,
      binarization: 'otsu',
      overThickRemovedFraction: 0,
      droppedAsDuplicates: 0,
    },
    timingsMs: {},
    ...overrides,
  };
}

export const PLAN: PlanFileDto = {
  id: 'plan-1',
  originalName: 'plan.png',
  mime: 'image/png',
  sizeBytes: 100,
  originalUrl: '/files/plan-1/original.png',
  rasterUrl: '/files/plan-1/raster.png',
  widthPx: 1000,
  heightPx: 800,
  originalWidthPx: 1000,
  originalHeightPx: 800,
  pdfPageCount: null,
  downscaled: false,
};

/** A calibrated Plan setup project (1 px = 1 cm) with a plan file, around `doc`. */
export function detectStore(doc: ProjectDoc = fixtureDoc.empty()): AppStoreApi {
  return createAppStore({
    projectId: 'proj-1',
    doc: { ...doc, calibration: { p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 }, lengthCm: 100 } },
    view: { ...DEFAULT_VIEW_STATE, step: 'setup', viewMode: '2d', activeLayoutId: 'layout-1' },
    plan: PLAN,
    modelAssets: [],
  });
}
