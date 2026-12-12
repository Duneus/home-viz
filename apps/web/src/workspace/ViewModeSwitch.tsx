import { useAppStore, useAppStoreApi } from '../store/store';
import { Tooltip } from '../ui/Tooltip';
import styles from './ViewModeSwitch.module.css';

const MODES = [
  { mode: '2d', label: '2D', key: '1' },
  { mode: 'split', label: 'Split', key: '2' },
  { mode: '3d', label: '3D', key: '3' },
] as const;

/** 2D / Split / 3D (shortcuts 1, 2, 3). */
export function ViewModeSwitch() {
  const store = useAppStoreApi();
  const current = useAppStore((s) => s.view.viewMode);
  return (
    <fieldset className={styles.group} aria-label="View mode">
      {MODES.map(({ mode, label, key }) => (
        <Tooltip key={mode} text={`${label} view (${key})`} placement="bottom">
          <button
            type="button"
            className={`${styles.button} ${current === mode ? styles.active : ''}`}
            aria-pressed={current === mode}
            data-testid={`view-mode-${mode}`}
            onClick={() => store.getState().setViewMode(mode)}
          >
            {label}
          </button>
        </Tooltip>
      ))}
    </fieldset>
  );
}
