import { STATUS_SLOTS } from './statusSlots';

/** WP-10b: status bar. Scaffold: renders the registered slots in order. */
export function StatusBar() {
  return (
    <footer data-testid="status-bar">
      {STATUS_SLOTS.map(({ id, Component }) => (
        <Component key={id} />
      ))}
    </footer>
  );
}
