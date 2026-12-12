import { useMemo } from 'react';
import { selectWarningsSafe, warningCountText, warningEntries } from '../../panels/warnings/warningList';
import { revealWarnings } from '../../panels/warnings/warningsPanelStore';
import { useAppStore } from '../../store/store';
import { AlertTriangle } from '../../ui/icons';
import styles from '../StatusBar.module.css';

/** Warning count of the layout shown (R-50); a click opens the warnings panel. Absent in Plan setup. */
export function WarningCountSlot() {
  const furnish = useAppStore((s) => s.view.step === 'furnish');
  const warnings = useAppStore(selectWarningsSafe);
  const placements = useAppStore((s) => s.doc.placements);
  const count = useMemo(() => warningEntries(warnings, placements).length, [warnings, placements]);
  if (!furnish) return null;
  return (
    <button
      type="button"
      className={styles.toggle}
      onClick={revealWarnings}
      data-testid="status-warnings"
      data-count={count}
      style={count > 0 ? { color: 'var(--c-danger)', fontWeight: 600 } : undefined}
    >
      {count > 0 && <AlertTriangle size={13} aria-hidden="true" />}
      {warningCountText(count)}
    </button>
  );
}
