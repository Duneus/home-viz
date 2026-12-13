import { type ReactNode, useEffect, useId, useLayoutEffect, useRef } from 'react';
import { Button } from './Button';
import styles from './Dialog.module.css';
import { registerModal } from './dialogRegistry';
import { X } from './icons';
import { raiseToasts } from './toastStore';

export interface DialogProps {
  open: boolean;
  /** Esc, the X button, a backdrop click, or a native `close`. Not called when `dismissible` is false. */
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  /** Button row at the bottom (use `Button`s). */
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  /** false: only the dialog's own buttons close it (e.g. while a request is running). Default true. */
  dismissible?: boolean;
  /** Test id on the `<dialog>` element. */
  testId?: string;
}

/**
 * A modal on the native `<dialog>` element: focus trap, Esc, inert background and top-layer stacking come from the
 * browser. Children are mounted only while open, so forms start fresh each time. Put `data-autofocus` on the element
 * that should receive focus first (inputs are selected).
 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  dismissible = true,
  testId,
}: DialogProps) {
  if (!open) return null;
  return (
    <OpenDialog
      onClose={onClose}
      title={title}
      description={description}
      footer={footer}
      size={size}
      dismissible={dismissible}
      testId={testId}
    >
      {children}
    </OpenDialog>
  );
}

function OpenDialog({
  onClose,
  title,
  description,
  children,
  footer,
  size,
  dismissible,
  testId,
}: Omit<DialogProps, 'open'> & { size: NonNullable<DialogProps['size']>; dismissible: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const dismissibleRef = useRef(dismissible);
  dismissibleRef.current = dismissible;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // jsdom (component tests) has no showModal.
    if (typeof el.showModal === 'function') el.showModal();
    else el.setAttribute('open', '');
    raiseToasts();
    const target = el.querySelector<HTMLElement>('[data-autofocus]');
    if (target) {
      target.focus();
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) target.select();
    }
    return () => opener?.focus?.();
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onCancel = (e: Event) => {
      e.preventDefault(); // we unmount ourselves; the browser must not close it behind React's back
      if (dismissibleRef.current) onCloseRef.current();
    };
    el.addEventListener('cancel', onCancel);
    // Esc is routed through the registry too (the global keymap closes the topmost dialog even when focus is on <body>).
    const unregister = registerModal({
      requestClose: () => {
        if (dismissibleRef.current) onCloseRef.current();
      },
    });
    return () => {
      unregister();
      el.removeEventListener('cancel', onCancel);
    };
  }, []);

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Esc is handled by the native dialog `cancel` event
    <dialog
      ref={ref}
      className={`${styles.dialog} ${styles[size]}`}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      data-testid={testId}
      onClick={(e) => {
        // A click on the backdrop lands on the <dialog> element itself (the content fills the rest).
        if (e.target === e.currentTarget && dismissible) onClose();
      }}
    >
      <div className={styles.panel}>
        <header className={styles.header}>
          <h2 id={titleId} className={styles.title}>
            {title}
          </h2>
          {dismissible && (
            <button type="button" className={styles.close} aria-label="Close" onClick={onClose}>
              <X size={18} aria-hidden="true" />
            </button>
          )}
        </header>
        {description && (
          <p id={descId} className={styles.description}>
            {description}
          </p>
        )}
        {children && <div className={styles.body}>{children}</div>}
        {footer && <footer className={styles.footer}>{footer}</footer>}
      </div>
    </dialog>
  );
}

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  /** Red confirm button for destructive actions. */
  danger?: boolean;
  /** Request in flight: both buttons are inert and the dialog cannot be dismissed. */
  busy?: boolean;
  /** Failure of the last attempt, shown inline. */
  error?: string | null;
  onConfirm: () => void;
  onClose: () => void;
  testId?: string;
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel = 'Cancel',
  danger = false,
  busy = false,
  error = null,
  onConfirm,
  onClose,
  testId,
}: ConfirmDialogProps) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      dismissible={!busy}
      testId={testId}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy} data-autofocus={danger ? '' : undefined}>
            {cancelLabel}
          </Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            onClick={onConfirm}
            busy={busy}
            data-autofocus={danger ? undefined : ''}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className={styles.message}>{message}</div>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
    </Dialog>
  );
}
