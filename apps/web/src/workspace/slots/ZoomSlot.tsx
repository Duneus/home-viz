import { useAppStore } from '../../store/store';
import styles from '../StatusBar.module.css';

/** Zoom percentage; 100 % is one working-raster px per CSS px (R-28). */
export function ZoomSlot() {
  const zoom = useAppStore((s) => s.view.camera2D?.zoom ?? null);
  return (
    <span className={styles.slot} data-testid="status-zoom">
      {zoom === null ? 'Fit' : `${Math.round(zoom * 100)} %`}
    </span>
  );
}
