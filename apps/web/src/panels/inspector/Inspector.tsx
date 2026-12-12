import type { AppState } from '../../store/store';
import { useAppStore } from '../../store/store';
import styles from './Inspector.module.css';
import { INSPECTOR_SECTIONS } from './registry';

/** Heading of the panel: what the sections below describe. */
export function inspectorTitle(s: Pick<AppState, 'selection'>): string {
  const sel = s.selection;
  const count =
    sel.kind === 'structure'
      ? sel.wallIds.length + sel.openingIds.length
      : sel.kind === 'items'
        ? sel.placementIds.length
        : 0;
  if (count === 0) return 'Project';
  return count === 1 ? 'Selection' : `${count} selected`;
}

/** Right-hand panel shell: shows the registry sections that apply to the selection (A§7.0); each reads the store itself. */
export function Inspector() {
  const title = useAppStore(inspectorTitle);
  // A string key keeps the selector stable: React re-renders only when the set of sections changes.
  const ids = useAppStore((s) =>
    INSPECTOR_SECTIONS.filter((section) => section.applies(s))
      .map((x) => x.id)
      .join(','),
  );
  const active = INSPECTOR_SECTIONS.filter((section) => ids.split(',').includes(section.id));
  return (
    <aside className={styles.inspector} aria-label="Inspector" data-testid="inspector">
      <h2 className={styles.title}>{title}</h2>
      <div className={styles.sections}>
        {active.map(({ id, Component }) => (
          <section key={id} className={styles.section} data-section={id}>
            <Component />
          </section>
        ))}
      </div>
    </aside>
  );
}
