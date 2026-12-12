import { type KeyboardEvent, type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Ellipsis } from './icons';
import styles from './Menu.module.css';
import { clampToViewport, floatingRoot } from './portal';

export interface MenuItem {
  label: string;
  onSelect: () => void;
  icon?: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  /** Draws a divider above this item. */
  separatorBefore?: boolean;
}

export interface MenuProps {
  /** Accessible name of the trigger button, e.g. "Actions for Flat on Dluga". */
  label: string;
  items: readonly MenuItem[];
  /** Trigger content; defaults to a "more" (...) icon. */
  children?: ReactNode;
  /** Which edge of the trigger the menu lines up with. */
  align?: 'start' | 'end';
  /** Adds to the trigger button's class (the default look is a square ghost icon button). */
  triggerClassName?: string;
  testId?: string;
}

/** A popup action menu: roving focus, arrow keys, Home/End, Esc, outside click. Items are plain callbacks. */
export function Menu({ label, items, children, align = 'end', triggerClassName, testId }: MenuProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`${children ? styles.textTrigger : styles.iconTrigger} ${triggerClassName ?? ''}`}
        aria-label={children ? undefined : label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        title={children ? undefined : label}
        data-testid={testId}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        {children ?? <Ellipsis size={18} aria-hidden="true" />}
      </button>
      {open && triggerRef.current && (
        <MenuPopup
          id={menuId}
          label={label}
          items={items}
          align={align}
          trigger={triggerRef.current}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function MenuPopup({
  id,
  label,
  items,
  align,
  trigger,
  onClose,
}: {
  id: string;
  label: string;
  items: readonly MenuItem[];
  align: 'start' | 'end';
  trigger: HTMLButtonElement;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const t = trigger.getBoundingClientRect();
    const size = { width: el.offsetWidth, height: el.offsetHeight };
    const left = align === 'end' ? t.right - size.width : t.left;
    // Open below the trigger; flip above when there is no room.
    const below = t.bottom + 4;
    const top = below + size.height > window.innerHeight - 8 ? t.top - size.height - 4 : below;
    setPos(clampToViewport({ left, top }, size));
  }, [trigger, align]);

  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[role=menuitem]:not(:disabled)')?.focus();
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!ref.current?.contains(target) && !trigger.contains(target)) onCloseRef.current();
    };
    const onViewportChange = () => onCloseRef.current();
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [trigger]);

  const enabledItems = () =>
    Array.from(ref.current?.querySelectorAll<HTMLElement>('[role=menuitem]:not(:disabled)') ?? []);

  const onKeyDown = (e: KeyboardEvent) => {
    const list = enabledItems();
    const index = list.indexOf(document.activeElement as HTMLElement);
    const focusAt = (i: number) => list[(i + list.length) % list.length]?.focus();
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        focusAt(index + 1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        focusAt(index <= 0 ? -1 : index - 1);
        break;
      case 'Home':
        e.preventDefault();
        focusAt(0);
        break;
      case 'End':
        e.preventDefault();
        focusAt(-1);
        break;
      case 'Escape':
        e.preventDefault();
        e.stopPropagation(); // keep Esc from also closing a dialog the trigger lives in
        trigger.focus();
        onClose();
        break;
      case 'Tab':
        onClose();
        break;
    }
  };

  const select = (item: MenuItem) => {
    // Hand focus back first so a dialog opened by the item restores it here when it closes.
    trigger.focus();
    onClose();
    item.onSelect();
  };

  return createPortal(
    <div
      ref={ref}
      id={id}
      role="menu"
      aria-label={label}
      tabIndex={-1}
      className={styles.menu}
      style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? 'visible' : 'hidden' }}
      onKeyDown={onKeyDown}
    >
      {items.map((item) => (
        <div key={item.label} role="none">
          {item.separatorBefore && <hr className={styles.separator} />}
          <button
            type="button"
            role="menuitem"
            className={`${styles.item} ${item.danger ? styles.danger : ''}`}
            disabled={item.disabled}
            onClick={() => select(item)}
          >
            {item.icon && <span className={styles.itemIcon}>{item.icon}</span>}
            {item.label}
          </button>
        </div>
      ))}
    </div>,
    floatingRoot(trigger),
  );
}
