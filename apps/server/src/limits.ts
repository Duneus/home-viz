// Dependency-free so config.ts can use it without loading better-sqlite3 (A§1.4).
const MiB = 1024 * 1024;

export interface Limits {
  planOriginalBytes: number;
  planRasterBytes: number;
  thumbBytes: number;
  modelBytes: number;
  jsonBodyBytes: number;
}

export const DEFAULT_LIMITS: Limits = {
  planOriginalBytes: 100 * MiB,
  planRasterBytes: 250 * MiB,
  thumbBytes: 2 * MiB,
  modelBytes: 50 * MiB,
  jsonBodyBytes: 25 * MiB,
};
