import type { Arbitrary } from 'fast-check';
import * as fc from 'fast-check';
import type { Calibration, ProjectDoc } from '../model/types';
import { rescaleDocument, setCalibration } from '../ops/calibration';
import { itemOpSequence } from './itemOpArbitraries';
import { structureOpSequence } from './opArbitraries';

/** Mixed all-ops sequences including rescale (WP-10c, the last package that provides domain ops). */
export type MixedOpStep = { label: string; apply(doc: ProjectDoc): void };

/** Scale factors: mostly plausible recalibrations, some extreme (1e-3 ... 1e3), a few that must be rejected. */
const factor: Arbitrary<number> = fc.oneof(
  { weight: 8, arbitrary: fc.double({ min: 0.2, max: 5, noNaN: true }) },
  { weight: 4, arbitrary: fc.double({ min: -3, max: 3, noNaN: true }).map((e) => 10 ** e) },
  { weight: 1, arbitrary: fc.constantFrom(1, 0, -1, Number.NaN, Number.POSITIVE_INFINITY, 1e-9, 1e9) },
);

const raster = fc.double({ min: 0, max: 4000, noNaN: true });
const calibration = fc.oneof(
  {
    weight: 8,
    arbitrary: fc.record({
      p1: fc.record({ x: raster, y: raster }),
      p2: fc.record({ x: raster, y: raster }),
      lengthCm: fc.double({ min: 10, max: 20_000, noNaN: true }),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      p1: fc.constant({ x: 5, y: 5 }),
      p2: fc.constantFrom({ x: 5, y: 5 }, { x: Number.NaN, y: 0 }, { x: 105, y: 5 }),
      lengthCm: fc.constantFrom(0, -50, Number.NaN, 500),
    }),
  },
);

type RescaleCommand = { kind: 'rescale'; k: number } | { kind: 'calibrate'; cal: Calibration };

const rescaleCommand: Arbitrary<RescaleCommand> = fc.oneof(
  factor.map((k): RescaleCommand => ({ kind: 'rescale', k })),
  calibration.map((cal): RescaleCommand => ({ kind: 'calibrate', cal })),
);

const toRescaleStep = (c: RescaleCommand): MixedOpStep =>
  c.kind === 'rescale'
    ? { label: 'rescaleDocument', apply: (doc) => void rescaleDocument(doc, c.k) }
    : { label: 'setCalibration', apply: (doc) => void setCalibration(doc, c.cal) };

const fraction = fc.integer({ min: 0, max: 9999 }).map((n) => n / 10_000);

/** Interleaves several streams, keeping each stream's own order; `picks` decide which stream moves next. */
function interleave<T>(streams: readonly (readonly T[])[], picks: readonly number[]): T[] {
  const next = streams.map(() => 0);
  const out: T[] = [];
  const left = (i: number) => (streams[i]?.length ?? 0) - (next[i] ?? 0);
  for (const f of picks) {
    const total = streams.reduce((n, _, i) => n + left(i), 0);
    if (total === 0) break;
    let at = f * total;
    for (let i = 0; i < streams.length; i++) {
      if (at < left(i)) {
        out.push((streams[i] as readonly T[])[next[i] as number] as T);
        next[i] = (next[i] as number) + 1;
        break;
      }
      at -= left(i);
    }
  }
  streams.forEach((s, i) => {
    out.push(...s.slice(next[i]));
  });
  return out;
}

/**
 * One mixed sequence over every domain op there is: WP-06's structure ops, WP-08's item and layout ops (each stream
 * keeps its own order and ids) and the recalibration ops `setCalibration` / `rescaleDocument`, which scale walls,
 * openings and the placements of EVERY layout. A share of the steps is invalid on purpose (NaN, zero lengths, scales
 * that leave the world): such a step must throw a `DomainError` and leave the document unchanged.
 */
export const mixedOpSequence = (doc: ProjectDoc): Arbitrary<MixedOpStep[]> =>
  fc
    .tuple(
      structureOpSequence(doc),
      itemOpSequence(doc),
      fc.array(rescaleCommand, { minLength: 1, maxLength: 6 }),
      fc.array(fraction, { minLength: 60, maxLength: 60 }),
    )
    .map(([structure, items, rescales, picks]) =>
      interleave<MixedOpStep>([structure.slice(0, 20), items.slice(0, 20), rescales.map(toRescaleStep)], picks),
    );
