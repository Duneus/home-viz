import type { ReactNode } from 'react';
import styles from './StructureInspector.module.css';

/** A labelled inspector row: the label on the left, the control filling the rest. */
export function Row({ label, mixed, children }: { label: string; mixed?: boolean; children: ReactNode }) {
  return (
    <div className={styles.row}>
      <span className={styles.label}>
        {label}
        {mixed && <span className={styles.mixed}>(mixed)</span>}
      </span>
      {children}
    </div>
  );
}

/** The one value all `values` share, or null when they differ (or there are none). */
export function commonValue(values: readonly number[]): number | null {
  const first = values[0];
  return first !== undefined && values.every((v) => Math.abs(v - first) < 1e-9) ? first : null;
}
