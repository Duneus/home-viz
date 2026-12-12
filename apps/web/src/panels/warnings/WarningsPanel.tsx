import { useEffect, useRef } from 'react';
import { selectCmPerPx } from '../../store/selectors';
import { useAppStore, useAppStoreApi } from '../../store/store';
import { AlertTriangle, Check, ChevronDown, ChevronRight } from '../../ui/icons';
import styles from './WarningsPanel.module.css';
import { selectWarningsSafe, warningCountText, warningEntries } from './warningList';
import { useWarningsPanel, warningsPanelStore } from './warningsPanelStore';

/** R-50: the warnings of the layout shown, below the inspector. A click selects the item and brings it into view. */
export function WarningsPanel() {
  const store = useAppStoreApi();
  const furnish = useAppStore((s) => s.view.step === 'furnish');
  const warnings = useAppStore(selectWarningsSafe);
  const placements = useAppStore((s) => s.doc.placements);
  const hasLayout = useAppStore((s) => s.view.activeLayoutId !== null);
  const open = useWarningsPanel((s) => s.open);
  const reveal = useWarningsPanel((s) => s.reveal);
  const root = useRef<HTMLElement>(null);

  useEffect(() => {
    if (reveal > 0) root.current?.scrollIntoView?.({ block: 'nearest' });
  }, [reveal]);

  if (!furnish || !hasLayout) return null;
  const entries = warningEntries(warnings, placements);

  const show = (id: string) => {
    const s = store.getState();
    s.setSelection({ kind: 'items', placementIds: [id] });
    const p = s.doc.placements[id];
    const cam = s.view.camera2D;
    if (p && cam) {
      const cmPerPx = selectCmPerPx(s) ?? 1;
      s.setCamera2D({ ...cam, cx: p.xCm / cmPerPx, cy: p.yCm / cmPerPx });
    }
  };

  return (
    <section ref={root} className={styles.panel} aria-label="Warnings" data-testid="warnings-panel">
      <button
        type="button"
        className={styles.header}
        aria-expanded={open}
        onClick={() => warningsPanelStore.setState({ open: !open })}
        data-testid="warnings-toggle"
      >
        {open ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
        <span className={styles.title}>Warnings</span>
        <span className={entries.length > 0 ? styles.count : styles.countZero} data-testid="warnings-count">
          {entries.length}
        </span>
      </button>
      {open &&
        (entries.length === 0 ? (
          <p className={styles.empty}>
            <Check size={14} aria-hidden="true" /> {warningCountText(0)}
          </p>
        ) : (
          <ul className={styles.list}>
            {entries.map((e) => (
              <li key={e.key}>
                <button
                  type="button"
                  className={styles.row}
                  onClick={() => show(e.placementId)}
                  data-testid="warning-row"
                >
                  <AlertTriangle size={14} className={styles.icon} aria-hidden="true" />
                  <span>{e.text}</span>
                </button>
              </li>
            ))}
          </ul>
        ))}
    </section>
  );
}
