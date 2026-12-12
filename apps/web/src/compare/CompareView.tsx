import { computeLayoutWarnings, type Id } from '@hvm/domain';
import { type PointerEvent, useEffect, useMemo } from 'react';
import { exitCompare, sortedLayouts, switchCompare } from '../editor/actions/layouts';
import { setCompareLayouts } from '../plan2d/layers/diff';
import { PlanView } from '../plan2d/PlanView';
import { selectGeometry } from '../store/selectors';
import { useAppStore, useAppStoreApi } from '../store/store';
import { Button } from '../ui/Button';
import styles from './CompareView.module.css';
import { type ChangeLine, changeLines, summarize } from './summary';

export interface CompareViewProps {
  /** Layouts A and B from `?compare=a,b`. */
  layoutIds: [Id, Id];
}

/**
 * Two PlanViews side by side (R-60). Both draw the one shared camera of the store, so pan and zoom stay in sync; the
 * diff layer marks what differs; a summary gives item and warning counts per layout. Read-only: the tool is Pan.
 */
export function CompareView({ layoutIds }: CompareViewProps) {
  const [a, b] = layoutIds;
  const store = useAppStoreApi();
  const layouts = useAppStore((s) => s.doc.layouts);
  const both = a in layouts && b in layouts;

  useEffect(() => {
    if (!both) return;
    const s = store.getState();
    const previousTool = s.tool;
    s.setSelection({ kind: 'none' });
    s.setTool('pan');
    setCompareLayouts({ a, b });
    const startMode = s.view.viewMode;
    // Choosing 2D, Split or 3D in the header leaves the comparison.
    const stop = store.subscribe(
      (st) => st.view.viewMode,
      (mode) => {
        if (mode !== startMode) exitCompare(store);
      },
    );
    return () => {
      stop();
      setCompareLayouts(null);
      if (store.getState().tool === 'pan') store.getState().setTool(previousTool);
    };
  }, [store, a, b, both]);

  if (!both) return <MissingLayout />;
  return <ComparePanes a={a} b={b} />;
}

function MissingLayout() {
  const store = useAppStoreApi();
  return (
    <div className={styles.missing} data-testid="compare-missing">
      <h2>These layouts can no longer be compared</h2>
      <p>One of them was deleted. Undo brings it back.</p>
      <Button variant="primary" onClick={() => exitCompare(store)}>
        Back to the editor
      </Button>
    </div>
  );
}

function ComparePanes({ a, b }: { a: Id; b: Id }) {
  const store = useAppStoreApi();
  const projectId = useAppStore((s) => s.projectId);
  const doc = useAppStore((s) => s.doc);
  const geometry = useAppStore(selectGeometry);
  const layoutList = useMemo(() => sortedLayouts(doc), [doc]);
  const stats = useMemo(
    () => summarize(doc, a, b, (layoutId) => computeLayoutWarnings(doc, layoutId, geometry)),
    [doc, geometry, a, b],
  );
  const lines = useMemo(() => changeLines(stats.diff), [stats.diff]);

  const pick = (side: 'a' | 'b', id: Id) => {
    // Choosing the layout the other pane shows swaps them.
    const next: [Id, Id] = side === 'a' ? (id === b ? [id, a] : [id, b]) : id === a ? [b, id] : [a, id];
    switchCompare(projectId, next);
  };
  const edit = (id: Id) => {
    store.getState().setActiveLayout(id);
    exitCompare(store);
  };
  // Left-drag pans; another tool (picked in the toolbar) would edit one of the layouts, so it gets no pointer.
  const blockEditing = (e: PointerEvent) => {
    const s = store.getState();
    if (s.tool !== 'pan' && !s.modifiers.space && e.button !== 1) e.stopPropagation();
  };

  return (
    <div className={styles.compare} data-testid="compare-view">
      <div className={styles.bar}>
        <LayoutSelect side="a" value={a} layouts={layoutList} onChange={(id) => pick('a', id)} />
        <span className={styles.vs}>vs</span>
        <LayoutSelect side="b" value={b} layouts={layoutList} onChange={(id) => pick('b', id)} />
        <ul className={styles.legend} aria-label="Legend">
          <li data-kind="removed">
            Only in A <b data-testid="compare-count-removed">{stats.diff.onlyA.length}</b>
          </li>
          <li data-kind="added">
            Only in B <b data-testid="compare-count-added">{stats.diff.onlyB.length}</b>
          </li>
          <li data-kind="changed">
            Changed <b data-testid="compare-count-changed">{stats.diff.changed.length}</b>
          </li>
          <li data-kind="same">
            Same <b data-testid="compare-count-same">{stats.diff.unchanged.length}</b>
          </li>
        </ul>
        <Button
          size="sm"
          variant="secondary"
          className={styles.exit}
          onClick={() => exitCompare(store)}
          data-testid="compare-exit"
        >
          Exit compare
        </Button>
      </div>

      <div className={styles.panes} onPointerDownCapture={blockEditing}>
        {(['a', 'b'] as const).map((side) => {
          const id = side === 'a' ? a : b;
          const s = stats[side];
          return (
            <section
              key={side}
              className={styles.pane}
              data-testid={`compare-pane-${side}`}
              aria-label={`Layout ${side.toUpperCase()}: ${s.name}`}
            >
              <header className={styles.paneHeader}>
                <span className={styles.side}>{side.toUpperCase()}</span>
                <span className={styles.name} data-testid={`compare-name-${side}`}>
                  {s.name}
                </span>
                <span className={styles.count} data-testid={`compare-items-${side}`}>
                  {s.items} {s.items === 1 ? 'item' : 'items'}
                </span>
                <span
                  className={styles.count}
                  data-warn={s.warnings ? '' : undefined}
                  data-testid={`compare-warnings-${side}`}
                >
                  {s.warnings === null
                    ? 'warnings unavailable'
                    : `${s.warnings} ${s.warnings === 1 ? 'warning' : 'warnings'}`}
                </span>
                <Button size="sm" variant="ghost" onClick={() => edit(id)} data-testid={`compare-edit-${side}`}>
                  Edit
                </Button>
              </header>
              <div className={styles.paneBody}>
                <PlanView layoutId={id} viewId={side === 'a' ? 'compareA' : 'compareB'} />
              </div>
            </section>
          );
        })}
      </div>

      <ChangeList lines={lines} />
    </div>
  );
}

function LayoutSelect({
  side,
  value,
  layouts,
  onChange,
}: {
  side: 'a' | 'b';
  value: Id;
  layouts: readonly { id: Id; name: string }[];
  onChange(id: Id): void;
}) {
  return (
    <label className={styles.select}>
      <span className={styles.side}>{side.toUpperCase()}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} data-testid={`compare-select-${side}`}>
        {layouts.map((l) => (
          <option key={l.id} value={l.id}>
            {l.name}
          </option>
        ))}
      </select>
    </label>
  );
}

function ChangeList({ lines }: { lines: readonly ChangeLine[] }) {
  if (lines.length === 0) {
    return (
      <p className={styles.same} data-testid="compare-identical">
        These layouts hold the same items in the same places.
      </p>
    );
  }
  return (
    <ul className={styles.changes} aria-label="Differences" data-testid="compare-change-list">
      {lines.map((l) => (
        <li key={l.key} data-kind={l.kind} data-testid="compare-change">
          <span className={styles.dot} />
          <b>{l.name}</b> {l.text}
        </li>
      ))}
    </ul>
  );
}
