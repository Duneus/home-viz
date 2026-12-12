import { selectCmPerPx } from '../../store/selectors';
import { useAppStore } from '../../store/store';
import styles from '../StatusBar.module.css';

/** "1 px = 0.84 cm" (raster px), or a hint while the plan is uncalibrated. */
export function scaleLabel(cmPerPx: number | null): string {
  return cmPerPx === null ? 'Scale not set' : `1 px = ${Number(cmPerPx.toFixed(2))} cm`;
}

export function ScaleSlot() {
  const cmPerPx = useAppStore(selectCmPerPx);
  return (
    <span className={styles.slot} data-testid="status-scale" data-calibrated={cmPerPx !== null}>
      {scaleLabel(cmPerPx)}
    </span>
  );
}
