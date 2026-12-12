import { type KeyboardEvent, type PointerEvent, type ReactNode, useRef, useState } from 'react';
import { useGlobalStore } from '../store/globalStore';
import styles from './SplitPane.module.css';

export const MIN_SPLIT_RATIO = 0.2;
export const MAX_SPLIT_RATIO = 0.8;
const KEY_STEP = 0.02;

export const clampSplitRatio = (r: number): number => Math.min(MAX_SPLIT_RATIO, Math.max(MIN_SPLIT_RATIO, r));

/** Two panes side by side with a draggable divider; the ratio is the global `splitRatio` setting (2D share). */
export function SplitPane({ left, right }: { left: ReactNode; right: ReactNode }) {
  const saved = useGlobalStore((s) => s.settings.splitRatio);
  const setSettings = useGlobalStore((s) => s.setSettings);
  const [dragRatio, setDragRatio] = useState<number | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const ratio = clampSplitRatio(dragRatio ?? saved);

  const ratioAt = (e: PointerEvent): number => {
    const rect = rootRef.current?.getBoundingClientRect();
    return rect && rect.width > 0 ? clampSplitRatio((e.clientX - rect.left) / rect.width) : ratio;
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const delta = e.key === 'ArrowLeft' ? -KEY_STEP : e.key === 'ArrowRight' ? KEY_STEP : 0;
    if (delta === 0) return;
    e.preventDefault();
    setSettings({ splitRatio: clampSplitRatio(ratio + delta) });
  };

  return (
    <div
      ref={rootRef}
      className={styles.split}
      data-testid="split-pane"
      data-dragging={dragRatio !== null || undefined}
    >
      <div className={styles.pane} style={{ flexBasis: `${ratio * 100}%` }}>
        {left}
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: a focusable, draggable separator is a widget; <hr> cannot take focus or a value */}
      <div
        className={styles.divider}
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize the 2D and 3D views"
        aria-valuemin={Math.round(MIN_SPLIT_RATIO * 100)}
        aria-valuemax={Math.round(MAX_SPLIT_RATIO * 100)}
        aria-valuenow={Math.round(ratio * 100)}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragRatio(ratioAt(e));
        }}
        onPointerMove={(e) => {
          if (dragRatio !== null) setDragRatio(ratioAt(e));
        }}
        onPointerUp={(e) => {
          if (dragRatio === null) return;
          setSettings({ splitRatio: ratioAt(e) });
          setDragRatio(null);
        }}
      />
      <div className={styles.pane} style={{ flexBasis: `${(1 - ratio) * 100}%` }}>
        {right}
      </div>
    </div>
  );
}
