import styles from './StatusBar.module.css';
import { STATUS_SLOTS } from './statusSlots';

/** Bottom bar: cursor, scale, zoom and snapping on the left, the warning count on the right (plan §5.2). */
export function StatusBar() {
  return (
    <footer className={styles.bar} data-testid="status-bar">
      <div className={styles.group}>
        {STATUS_SLOTS.filter((s) => s.align === 'left').map(({ id, Component }) => (
          <Component key={id} />
        ))}
      </div>
      <div className={styles.group}>
        {STATUS_SLOTS.filter((s) => s.align === 'right').map(({ id, Component }) => (
          <Component key={id} />
        ))}
      </div>
    </footer>
  );
}
