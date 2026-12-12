import { LAYOUT_NAME_LENGTH_RANGE } from '@hvm/domain';
import { useState } from 'react';
import { useStore } from 'zustand';
import { exitCompare, layoutNameTaken, layoutUi, renameLayoutTo, sortedLayouts } from '../editor/actions/layouts';
import { runAction } from '../editor/actions/run';
import { useRoute } from '../router';
import { useAppStore, useAppStoreApi } from '../store/store';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Check, ChevronDown, Copy, Pencil, Plus, Trash2 } from '../ui/icons';
import { Menu, type MenuItem } from '../ui/Menu';
import styles from './LayoutSwitcher.module.css';

/** The layout dropdown of the header (R-59): switch, new, duplicate, rename, delete, and the entry to Compare (R-60). */
export function LayoutSwitcher() {
  const store = useAppStoreApi();
  const layouts = useAppStore((s) => s.doc.layouts);
  const activeId = useAppStore((s) => s.view.activeLayoutId);
  const route = useRoute();
  const comparing = route.name === 'workspace' && route.compare !== null;
  const list = sortedLayouts({ layouts });
  const active = activeId !== null ? layouts[activeId] : undefined;
  const onlyOne = list.length <= 1;

  const items: MenuItem[] = [
    ...list.map((l) => ({
      label: l.name,
      icon: l.id === activeId ? <Check size={16} aria-hidden="true" /> : <span className={styles.noCheck} />,
      onSelect: () => {
        store.getState().setActiveLayout(l.id);
        if (comparing) exitCompare(store);
      },
    })),
    {
      label: 'New layout',
      icon: <Plus size={16} aria-hidden="true" />,
      separatorBefore: true,
      onSelect: () => runAction(store, 'newLayout'),
    },
    {
      label: 'Duplicate layout',
      icon: <Copy size={16} aria-hidden="true" />,
      onSelect: () => runAction(store, 'duplicateLayout'),
    },
    {
      label: 'Rename layout…',
      icon: <Pencil size={16} aria-hidden="true" />,
      onSelect: () => runAction(store, 'renameLayout'),
    },
    {
      label: 'Delete layout',
      icon: <Trash2 size={16} aria-hidden="true" />,
      danger: true,
      disabled: onlyOne,
      onSelect: () => runAction(store, 'deleteLayout'),
    },
    {
      label: comparing ? 'Exit compare' : 'Compare layouts',
      separatorBefore: true,
      disabled: onlyOne && !comparing,
      onSelect: () => runAction(store, 'toggleCompare'),
    },
  ];

  return (
    <>
      <Menu label="Layouts" testId="layout-switcher" align="end" triggerClassName={styles.trigger} items={items}>
        <span className={styles.name} data-testid="layout-name">
          {comparing ? 'Comparing' : (active?.name ?? 'Layout')}
        </span>
        <ChevronDown size={14} aria-hidden="true" />
      </Menu>
      <RenameDialog />
    </>
  );
}

function RenameDialog() {
  const renamingId = useStore(layoutUi, (s) => s.renamingId);
  const close = () => layoutUi.setState({ renamingId: null });
  return (
    <Dialog open={renamingId !== null} onClose={close} title="Rename layout" size="sm" testId="layout-rename-dialog">
      {renamingId !== null && <RenameForm id={renamingId} onDone={close} />}
    </Dialog>
  );
}

function RenameForm({ id, onDone }: { id: string; onDone: () => void }) {
  const store = useAppStoreApi();
  const current = useAppStore((s) => s.doc.layouts[id]?.name ?? '');
  const [name, setName] = useState(current);
  const trimmed = name.trim();
  const lengthOk = trimmed.length >= LAYOUT_NAME_LENGTH_RANGE[0] && trimmed.length <= LAYOUT_NAME_LENGTH_RANGE[1];
  const clash = lengthOk && layoutNameTaken(store.getState().doc, trimmed, id);
  const valid = lengthOk && !clash;

  const submit = () => {
    if (!valid) return;
    if (trimmed === current || renameLayoutTo(store, id, trimmed)) onDone();
  };

  return (
    <form
      className={styles.form}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <label className={styles.field}>
        <span className={styles.label}>Name</span>
        <input
          className={styles.input}
          value={name}
          maxLength={LAYOUT_NAME_LENGTH_RANGE[1]}
          onChange={(e) => setName(e.target.value)}
          aria-invalid={valid ? undefined : true}
          data-autofocus=""
          data-testid="layout-rename-input"
        />
      </label>
      {clash && <p className={styles.error}>Another layout already has this name.</p>}
      <div className={styles.footer}>
        <Button onClick={onDone}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={!valid} data-testid="layout-rename-save">
          Rename
        </Button>
      </div>
    </form>
  );
}
