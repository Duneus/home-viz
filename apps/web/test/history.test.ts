import { DomainError, type ProjectDoc } from '@hvm/domain';
import fc from 'fast-check';
import { produceWithPatches } from 'immer';
import { describe, expect, it } from 'vitest';
import {
  affectedLayouts,
  EMPTY_HISTORY,
  HISTORY_LIMIT,
  type History,
  type HistoryStep,
  layoutToActivate,
  MERGE_WINDOW_MS,
  pushStep,
  redoStep,
  undoStep,
} from '../src/store/history';
import {
  addPlacement,
  baseDoc,
  createLayout,
  deleteLayout,
  deletePlacement,
  L1,
  L2,
  moveWall,
  placement,
  setPose,
} from './support/stubOps';

function stepOf(
  doc: ProjectDoc,
  op: (d: ProjectDoc) => void,
  opts: { at?: number; mergeKey?: string; label?: string } = {},
): { next: ProjectDoc; step: HistoryStep } {
  const [next, patches, inversePatches] = produceWithPatches(doc, (d) => {
    op(d as ProjectDoc);
  });
  return {
    next,
    step: {
      label: opts.label ?? 'op',
      patches,
      inversePatches,
      affectedLayoutIds: affectedLayouts(patches, doc, next),
      mergeKey: opts.mergeKey ?? null,
      at: opts.at ?? 0,
    },
  };
}

describe('history', () => {
  it('pushes, undoes and redoes a step', () => {
    const doc = baseDoc();
    const { next, step } = stepOf(doc, moveWall('w1', 100, 100));
    const h = pushStep(EMPTY_HISTORY, step);
    const undone = undoStep(h, next);
    expect(undone?.doc).toEqual(doc);
    expect(undone?.history.future).toHaveLength(1);
    const redone = redoStep(undone?.history as History, undone?.doc as ProjectDoc);
    expect(redone?.doc).toEqual(next);
    expect(undoStep(EMPTY_HISTORY, doc)).toBeNull();
    expect(redoStep(EMPTY_HISTORY, doc)).toBeNull();
  });

  it('push clears the future', () => {
    const doc = baseDoc();
    const a = stepOf(doc, setPose('p1', 1, 1));
    const h1 = pushStep(EMPTY_HISTORY, a.step);
    const undone = undoStep(h1, a.next);
    const b = stepOf(undone?.doc as ProjectDoc, setPose('p1', 2, 2));
    expect(pushStep(undone?.history as History, b.step).future).toEqual([]);
  });

  it('keeps at most HISTORY_LIMIT steps, dropping the oldest', () => {
    let doc = baseDoc();
    let h = EMPTY_HISTORY;
    for (let i = 0; i < HISTORY_LIMIT + 20; i++) {
      const s = stepOf(doc, setPose('p1', i, i), { label: `s${i}`, at: i });
      doc = s.next;
      h = pushStep(h, s.step);
    }
    expect(HISTORY_LIMIT).toBeGreaterThanOrEqual(100);
    expect(h.past).toHaveLength(HISTORY_LIMIT);
    expect(h.past[0]?.label).toBe('s20');
  });

  describe('merging (R-05d)', () => {
    const nudge = (doc: ProjectDoc, x: number, at: number) =>
      stepOf(doc, setPose('p1', x, 100), { mergeKey: 'nudge:p1', at });

    it('merges same-key steps within the window and rolls the window', () => {
      const doc = baseDoc();
      const a = nudge(doc, 101, 0);
      const b = nudge(a.next, 102, MERGE_WINDOW_MS);
      const c = nudge(b.next, 103, 2 * MERGE_WINDOW_MS); // 1 s after the last merged nudge, 2 s after the first
      const h = [a, b, c].reduce((acc, s) => pushStep(acc, s.step), EMPTY_HISTORY);
      expect(h.past).toHaveLength(1);
      const undone = undoStep(h, c.next);
      expect(undone?.doc).toEqual(doc); // one undo reverts all three nudges
      const redone = redoStep(undone?.history as History, undone?.doc as ProjectDoc);
      expect(redone?.doc).toEqual(c.next);
    });

    it('does not merge outside the window or with another key', () => {
      const doc = baseDoc();
      const a = nudge(doc, 101, 0);
      const late = nudge(a.next, 102, MERGE_WINDOW_MS + 1);
      expect(pushStep(pushStep(EMPTY_HISTORY, a.step), late.step).past).toHaveLength(2);
      const other = stepOf(a.next, setPose('p1', 5, 5), { mergeKey: 'nudge:p2', at: 10 });
      expect(pushStep(pushStep(EMPTY_HISTORY, a.step), other.step).past).toHaveLength(2);
    });

    it('never merges into a step that went through undo/redo', () => {
      const doc = baseDoc();
      const a = nudge(doc, 101, 0);
      let h = pushStep(EMPTY_HISTORY, a.step);
      const undone = undoStep(h, a.next);
      const redone = redoStep(undone?.history as History, undone?.doc as ProjectDoc);
      h = redone?.history as History;
      const b = nudge(a.next, 102, 100);
      expect(pushStep(h, b.step).past).toHaveLength(2);
    });

    it('never merges while the future is non-empty', () => {
      const doc = baseDoc();
      const a = nudge(doc, 101, 0);
      const b = nudge(a.next, 102, 10);
      const h: History = { past: [a.step], future: [b.step] };
      const c = nudge(a.next, 103, 20);
      expect(pushStep(h, c.step).past).toHaveLength(2);
    });
  });

  describe('layoutToActivate (R-05b)', () => {
    const layout2 = (d: ProjectDoc) => setPose('p3', 1, 1)(d);

    it('switches to the affected layout when the active one is not affected', () => {
      const doc = baseDoc();
      const { next, step } = stepOf(doc, layout2);
      expect(step.affectedLayoutIds).toEqual([L2]);
      expect(layoutToActivate(step, L1, next)).toBe(L2);
    });

    it('stays when the step touches the active layout, even with several layouts', () => {
      const doc = baseDoc();
      const { next, step } = stepOf(doc, (d) => {
        setPose('p1', 1, 1)(d);
        setPose('p3', 1, 1)(d);
      });
      expect(new Set(step.affectedLayoutIds)).toEqual(new Set([L1, L2]));
      expect(layoutToActivate(step, L1, next)).toBeNull();
      expect(layoutToActivate(step, L2, next)).toBeNull();
    });

    it('a multi-layout step that misses the active layout switches to its first layout by sortOrder', () => {
      const doc = baseDoc();
      doc.layouts.l3 = { id: 'l3', name: 'Layout 3', sortOrder: 2, createdAt: '2026-01-01T00:00:00.000Z' };
      const { next, step } = stepOf(doc, (d) => {
        setPose('p3', 1, 1)(d);
        addPlacement(placement('p9', 'l3'))(d);
      });
      expect(layoutToActivate(step, 'l3x', next)).toBe(L2);
      expect(layoutToActivate({ ...step, affectedLayoutIds: ['l3', L2] }, L1, next)).toBe(L2);
    });

    it('leaves the active layout alone for steps that touch no layout', () => {
      const { next, step } = stepOf(baseDoc(), moveWall('w1', 50, 50));
      expect(step.affectedLayoutIds).toEqual([]);
      expect(layoutToActivate(step, L2, next)).toBeNull();
    });

    it('handles layout creation and deletion, including a vanished active layout', () => {
      const doc = baseDoc();
      const created = stepOf(doc, createLayout({ id: 'l3', name: 'L3', sortOrder: 2, createdAt: 'x' }));
      expect(created.step.affectedLayoutIds).toEqual(['l3']);
      // undo of the creation while l3 is active: l3 is gone, fall back to the first layout
      expect(layoutToActivate(created.step, 'l3', doc)).toBe(L1);
      const deleted = stepOf(doc, deleteLayout(L2));
      expect(deleted.step.affectedLayoutIds).toEqual([L2]); // via both ['layouts'] and ['placements'] paths
      // undo of the deletion (doc has L2 again) while L1 is active -> switch to the restored layout
      expect(layoutToActivate(deleted.step, L1, doc)).toBe(L2);
      // redo of the deletion while L2 was active: it no longer exists
      expect(layoutToActivate(deleted.step, L2, deleted.next)).toBe(L1);
    });

    it('placement moves between layouts report both layouts', () => {
      const { step } = stepOf(baseDoc(), (d) => {
        const p = d.placements.p1;
        if (p) p.layoutId = L2;
      });
      expect(new Set(step.affectedLayoutIds)).toEqual(new Set([L1, L2]));
      expect(deletePlacement).toBeDefined();
    });
  });

  describe('properties', () => {
    type OpKind = 0 | 1 | 2 | 3 | 4;
    it('undo all returns the original doc, redo all the final doc', () => {
      fc.assert(
        fc.property(
          fc.array(fc.tuple(fc.constantFrom<OpKind>(0, 1, 2, 3, 4), fc.integer({ min: 1, max: 500 })), {
            maxLength: 40,
          }),
          (ops) => {
            const original = baseDoc();
            let doc = original;
            let h: History = EMPTY_HISTORY;
            let n = 0;
            for (const [kind, v] of ops) {
              n += 1;
              const op =
                kind === 0
                  ? setPose('p1', v, v)
                  : kind === 1
                    ? moveWall('w1', v + 1, v + 1)
                    : kind === 2
                      ? addPlacement(placement(`n${n}`, n % 2 ? L1 : L2, v, v, n))
                      : kind === 3
                        ? createLayout({ id: `l${n}`, name: `L${n}`, sortOrder: n + 5, createdAt: 'x' })
                        : (d: ProjectDoc) => {
                            const id = Object.keys(d.placements)[0];
                            if (id) delete d.placements[id];
                          };
              let s: ReturnType<typeof stepOf>;
              try {
                s = stepOf(doc, op, { at: n * 5000 });
              } catch (e) {
                if (e instanceof DomainError) continue; // e.g. moving a placement the sequence deleted
                throw e;
              }
              if (s.step.patches.length === 0) continue;
              doc = s.next;
              h = pushStep(h, s.step);
            }
            const final = doc;
            while (h.past.length > 0) {
              const u = undoStep(h, doc);
              if (!u) break;
              doc = u.doc;
              h = u.history;
            }
            expect(doc).toEqual(original);
            while (h.future.length > 0) {
              const r = redoStep(h, doc);
              if (!r) break;
              doc = r.doc;
              h = r.history;
            }
            expect(doc).toEqual(final);
          },
        ),
        { numRuns: 100 },
      );
    });
  });
});
