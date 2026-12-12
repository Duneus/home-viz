import { runAction } from '../../editor/actions/run';
import { selectCmPerPx } from '../../store/selectors';
import { useAppStore, useAppStoreApi } from '../../store/store';
import { Tooltip } from '../../ui/Tooltip';
import styles from '../StatusBar.module.css';

/** "1 px = 0.84 cm" (raster px), or a hint while the plan is uncalibrated. */
export function scaleLabel(cmPerPx: number | null): string {
  return cmPerPx === null ? 'Scale not set' : `1 px = ${Number(cmPerPx.toFixed(2))} cm`;
}

/** The scale; with a plan, clicking it starts calibrating (or recalibrating once the scale is set). */
export function ScaleSlot() {
  const store = useAppStoreApi();
  const cmPerPx = useAppStore(selectCmPerPx);
  const hasPlan = useAppStore((s) => s.plan !== null);
  const label = scaleLabel(cmPerPx);
  return (
    <span className={styles.slot} data-testid="status-scale" data-calibrated={cmPerPx !== null}>
      {hasPlan ? (
        <Tooltip
          text={cmPerPx === null ? 'Set the scale' : 'Recalibrate: click to measure a new reference length'}
          placement="top"
        >
          <button
            type="button"
            className={styles.toggle}
            data-testid="status-scale-button"
            onClick={() => runAction(store, cmPerPx === null ? 'toolCalibrate' : 'recalibrate')}
          >
            {label}
          </button>
        </Tooltip>
      ) : (
        label
      )}
    </span>
  );
}
