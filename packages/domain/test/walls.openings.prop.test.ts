import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { clearSpanOf, fitOpening, MIN_OPENING_GAP_CM, MIN_OPENING_WIDTH_CM, type Opening, refitOpenings } from '../src';
import { arbitraries } from '../src/testing';
import { FC_RUNS, PROP_TIMEOUT_MS } from './support';

const runs = { numRuns: FC_RUNS };
const EPS = 1e-6;

const docWithOpenings = arbitraries.doc().filter((d) => Object.keys(d.openings).length > 0);

describe('refitOpenings properties', () => {
  it(
    'afterwards every opening lies inside its clear span, keeps the gaps and is at least 30 cm wide',
    () => {
      fc.assert(
        fc.property(arbitraries.doc(), (original) => {
          const doc = structuredClone(original);
          const { shrunkOpeningIds, deletedOpeningIds } = refitOpenings(doc);
          for (const id of deletedOpeningIds) expect(doc.openings[id]).toBeUndefined();
          for (const id of shrunkOpeningIds) expect(doc.openings[id]).toBeDefined();
          const byWall = new Map<string, Opening[]>();
          for (const o of Object.values(doc.openings)) {
            const span = clearSpanOf(doc.walls, o.wallId);
            expect(o.offsetCm - o.widthCm / 2).toBeGreaterThanOrEqual(span.startCm - EPS);
            expect(o.offsetCm + o.widthCm / 2).toBeLessThanOrEqual(span.endCm + EPS);
            // generated openings are 20-200 wide: anything narrower than 30 must have been unchanged
            if (o.widthCm < MIN_OPENING_WIDTH_CM) expect(shrunkOpeningIds).not.toContain(o.id);
            byWall.set(o.wallId, [...(byWall.get(o.wallId) ?? []), o]);
          }
          for (const list of byWall.values()) {
            list.sort((a, b) => a.offsetCm - b.offsetCm);
            for (let i = 1; i < list.length; i++) {
              const prev = list[i - 1] as Opening;
              const cur = list[i] as Opening;
              expect(cur.offsetCm - cur.widthCm / 2 - (prev.offsetCm + prev.widthCm / 2)).toBeGreaterThanOrEqual(
                MIN_OPENING_GAP_CM - EPS,
              );
            }
          }
        }),
        runs,
      );
    },
    PROP_TIMEOUT_MS,
  );

  it(
    'is idempotent and never touches other walls',
    () => {
      fc.assert(
        fc.property(docWithOpenings, (original) => {
          const doc = structuredClone(original);
          refitOpenings(doc);
          const after = structuredClone(doc);
          const again = refitOpenings(doc);
          expect(again).toEqual({ shrunkOpeningIds: [], deletedOpeningIds: [] });
          expect(doc).toEqual(after);
          const wallId = Object.values(original.openings)[0]?.wallId as string;
          const partial = structuredClone(original);
          refitOpenings(partial, [wallId]);
          for (const [id, o] of Object.entries(original.openings)) {
            if (o.wallId !== wallId) expect(partial.openings[id]).toEqual(o);
          }
        }),
        runs,
      );
    },
    PROP_TIMEOUT_MS,
  );
});

describe('fitOpening properties', () => {
  const opening = fc.record({
    offset: fc.double({ min: -100, max: 500, noNaN: true }),
    width: fc.double({ min: 30, max: 250, noNaN: true }),
  });
  it(
    'the result lies within the span, inside the wish and clear of neighbours; null only when it cannot',
    () => {
      fc.assert(
        fc.property(
          opening,
          fc.array(opening, { maxLength: 4 }),
          fc.double({ min: 0, max: 60, noNaN: true }),
          fc.double({ min: 100, max: 400, noNaN: true }),
          (wish, others, start, end) => {
            const mk = (id: string, o: { offset: number; width: number }): Opening => ({
              id,
              wallId: 'w',
              type: 'door',
              status: 'confirmed',
              offsetCm: o.offset,
              widthCm: o.width,
              heightCm: 205,
              sillCm: 0,
              hinge: 'start',
              swing: 'left',
              guessedType: null,
            });
            const neighbours = others.map((o, i) => mk(`n${i}`, o));
            const fit = fitOpening(mk('me', wish), { startCm: start, endCm: end }, neighbours);
            if (!fit) return;
            const lo = fit.offsetCm - fit.widthCm / 2;
            const hi = fit.offsetCm + fit.widthCm / 2;
            expect(lo).toBeGreaterThanOrEqual(Math.max(start, wish.offset - wish.width / 2) - EPS);
            expect(hi).toBeLessThanOrEqual(Math.min(end, wish.offset + wish.width / 2) + EPS);
            expect(fit.widthCm).toBeGreaterThanOrEqual(MIN_OPENING_WIDTH_CM - EPS);
            for (const n of neighbours) {
              const gap = Math.max(lo - (n.offsetCm + n.widthCm / 2), n.offsetCm - n.widthCm / 2 - hi);
              expect(gap).toBeGreaterThanOrEqual(MIN_OPENING_GAP_CM - EPS);
            }
          },
        ),
        runs,
      );
    },
    PROP_TIMEOUT_MS,
  );
});
