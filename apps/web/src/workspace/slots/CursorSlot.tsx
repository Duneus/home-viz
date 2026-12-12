import { useCursorWorld } from '../../plan2d/cursorStore';
import { selectCmPerPx } from '../../store/selectors';
import { useAppStore } from '../../store/store';
import styles from '../StatusBar.module.css';

/** Cursor position over the plan ("x 312 cm  y 148 cm"); raster px until the plan is calibrated. */
export function CursorSlot() {
  const world = useCursorWorld();
  const calibrated = useAppStore((s) => selectCmPerPx(s) !== null);
  const unit = calibrated ? 'cm' : 'px';
  return (
    <span className={`${styles.slot} ${styles.cursor}`} data-testid="status-cursor">
      {world ? (
        <>
          x {Math.round(world.x)} {unit} &nbsp; y {Math.round(world.y)} {unit}
        </>
      ) : (
        'x –  y –'
      )}
    </span>
  );
}
