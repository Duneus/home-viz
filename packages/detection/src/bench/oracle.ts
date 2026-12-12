import type { DetectedWall, DetectionResult, SuggestedOpening } from '../types';
import { type BenchFixture, cmPerPxOf, type Detector } from './runner';

/**
 * Trivial detectors for proving the bench itself (WP-04a DoD) before the real detector (WP-04b) exists. They read
 * the fixture's ground truth, so they are test hooks, never product code.
 *
 * - `oracle`: the ground truth, exactly. Must pass every gate.
 * - `jittered`: thickness +10 %, everything shifted by (2, -1) cm (joins survive), one spurious 1.5 m wall in the
 *   top-left margin, openings 5 cm off. Must still pass the gates.
 * - `broken`: every third wall dropped and the rest thinned to 60 %. Must fail the hard gates.
 */
export type OracleMode = 'oracle' | 'jittered' | 'broken';

export function makeOracleDetector(mode: OracleMode): Detector {
  return (input, fx) => {
    const t = fx.truth;
    const s = cmPerPxOf(t.calibration);
    // the detector reports world cm relative to the ROI crop; the bench adds the ROI origin back
    const ox = t.roiPx.x * s;
    const oy = t.roiPx.y * s;
    const dx = mode === 'jittered' ? 2 : 0;
    const dy = mode === 'jittered' ? -1 : 0;
    const walls: DetectedWall[] = [];
    const idOf = new Map<number, string>();
    t.walls.forEach((w, i) => {
      if (mode === 'broken' && i % 3 === 2) return;
      const id = `w${walls.length}`;
      idOf.set(i, id);
      walls.push({
        tempId: id,
        a: { x: w.a.x - ox + dx, y: w.a.y - oy + dy },
        b: { x: w.b.x - ox + dx, y: w.b.y - oy + dy },
        thicknessCm:
          mode === 'jittered' ? w.thicknessCm * 1.1 : mode === 'broken' ? w.thicknessCm * 0.6 : w.thicknessCm,
        confidence: 1,
        danglingA: false,
        danglingB: false,
      });
    });
    if (mode === 'jittered') {
      const minX = Math.min(...t.walls.flatMap((w) => [w.a.x, w.b.x])) - ox - 120;
      const minY = Math.min(...t.walls.flatMap((w) => [w.a.y, w.b.y])) - oy - 120;
      walls.push({
        tempId: `w${walls.length}`,
        a: { x: minX, y: minY },
        b: { x: minX + 150, y: minY },
        thicknessCm: 12,
        confidence: 0.4,
        danglingA: true,
        danglingB: true,
      });
    }
    const openings: SuggestedOpening[] = [];
    t.openings.forEach((o, i) => {
      const wallTempId = idOf.get(o.wall);
      if (!wallTempId) return;
      openings.push({
        tempId: `o${i}`,
        wallTempId,
        offsetCm: o.offsetCm + (mode === 'jittered' ? 5 : 0),
        widthCm: o.widthCm,
        guessedType: o.type === 'window' ? 'window' : 'door',
      });
    });
    void input;
    return resultOf(walls, openings);
  };
}

export function resultOf(walls: DetectedWall[], openings: SuggestedOpening[]): DetectionResult {
  return {
    outcome: 'good',
    failureReason: null,
    walls,
    openings,
    suggestions: [],
    stats: {
      coverage: 1,
      densityMPerM2: 1,
      largestCycleAreaM2: 20,
      typicalThicknessCm: 10,
      dominantAngleDeg: 0,
      binarization: 'otsu',
      overThickRemovedFraction: 0,
      droppedAsDuplicates: 0,
    },
    mask: null,
    timingsMs: {},
  };
}

export type { BenchFixture };
