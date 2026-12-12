import { useGlobalStore } from '../../store/globalStore';
import { Check, X } from '../../ui/icons';
import { Tooltip } from '../../ui/Tooltip';
import styles from '../StatusBar.module.css';

/** "Snap ✓ Grid ✗": both are global settings (plan §5.2); Grid is also on G. */
export function SnapSlot() {
  const snapping = useGlobalStore((s) => s.settings.snapping);
  const grid = useGlobalStore((s) => s.settings.grid);
  const setSettings = useGlobalStore((s) => s.setSettings);
  const toggle = (label: string, title: string, on: boolean, flip: () => void, testId: string) => (
    <Tooltip text={`${title} is ${on ? 'on' : 'off'}`} placement="top">
      <button type="button" className={styles.toggle} aria-pressed={on} onClick={flip} data-testid={testId}>
        {label}
        {on ? <Check size={13} aria-hidden="true" /> : <X size={13} aria-hidden="true" />}
      </button>
    </Tooltip>
  );
  return (
    <span className={styles.slot}>
      {toggle(
        'Snap',
        'Snapping to walls and items',
        snapping,
        () => setSettings({ snapping: !snapping }),
        'status-snap',
      )}
      {toggle('Grid', 'The 5 cm grid, with snapping (G)', grid, () => setSettings({ grid: !grid }), 'status-grid')}
    </span>
  );
}
