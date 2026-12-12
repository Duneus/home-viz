import type { Id, Vec2, Wall } from '../src';

declare const process: { env: Record<string, string | undefined> };

/** Property-test run count: 100 by default, `FC_RUNS=1000 pnpm test` for deep runs (A§9.1). */
export const FC_RUNS = Number(process.env.FC_RUNS) > 0 ? Number(process.env.FC_RUNS) : 100;

/** Per-test timeout that scales with FC_RUNS (deep runs take longer than Vitest's 5 s default). */
export const PROP_TIMEOUT_MS = 5000 + FC_RUNS * 40;

export function wall(id: Id, a: Vec2, b: Vec2, thicknessCm = 12, heightCm = 260): Wall {
  return { id, a, b, thicknessCm, heightCm, source: 'manual', confidence: null, detectionRunId: null };
}

export const walls = (...list: Wall[]): Record<Id, Wall> => Object.fromEntries(list.map((w) => [w.id, w]));

export function expectPoint(actual: Vec2, expected: Vec2, digits = 6): void {
  const close = (p: number, q: number) => Math.abs(p - q) < 10 ** -digits;
  if (!(close(actual.x, expected.x) && close(actual.y, expected.y))) {
    throw new Error(`expected (${expected.x}, ${expected.y}) but got (${actual.x}, ${actual.y})`);
  }
}

/** True when every vertex coordinate of `poly` is within `eps` of some vertex of `other`. */
export const hasVertex = (poly: readonly Vec2[], p: Vec2, eps = 1e-6): boolean =>
  poly.some((q) => Math.abs(q.x - p.x) <= eps && Math.abs(q.y - p.y) <= eps);
