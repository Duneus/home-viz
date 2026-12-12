import { useEffect, useRef, useSyncExternalStore } from 'react';
import { Check, CircleAlert, Info, X } from './icons';
import styles from './Toast.module.css';
import { dismissToast, getToasts, onRaiseToasts, subscribeToasts, type ToastItem, type ToastKind } from './toastStore';

export { dismissToast, showToast, type ToastOptions } from './toastStore';

const ICONS: Record<ToastKind, typeof Info> = { info: Info, success: Check, error: CircleAlert };

/** Mount once. Renders every toast raised through `showToast`; errors are announced assertively. */
export function ToastRegion() {
  const toasts = useSyncExternalStore(subscribeToasts, getToasts, getToasts);
  const ref = useRef<HTMLDivElement>(null);

  // Popover API: puts the region in the top layer, above any open modal <dialog>.
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof el.showPopover !== 'function') return;
    const raise = () => {
      if (el.matches(':popover-open')) el.hidePopover();
      el.showPopover();
    };
    raise();
    onRaiseToasts(raise);
    return () => {
      onRaiseToasts(null);
      if (el.matches(':popover-open')) el.hidePopover();
    };
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (el && toasts.length > 0 && typeof el.showPopover === 'function') {
      el.hidePopover();
      el.showPopover();
    }
  }, [toasts.length]);

  return (
    <section ref={ref} className={styles.region} popover="manual" aria-label="Notifications" data-testid="toasts">
      {toasts.map((t) => (
        <ToastView key={t.id} toast={t} />
      ))}
    </section>
  );
}

function ToastView({ toast }: { toast: ToastItem }) {
  const Icon = ICONS[toast.kind];
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { id, durationMs } = toast;

  const arm = () => {
    if (durationMs === null) return;
    timer.current = setTimeout(() => dismissToast(id), durationMs);
  };
  const disarm = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: arm/disarm only read stable values (id, durationMs)
  useEffect(() => {
    arm();
    return disarm;
  }, [id, durationMs]);

  return (
    // Hovering or focusing a toast pauses its countdown so the action stays reachable.
    // biome-ignore lint/a11y/noStaticElementInteractions: the handlers only pause the countdown; the buttons inside do the work
    <div
      className={`${styles.toast} ${styles[toast.kind]}`}
      role={toast.kind === 'error' ? 'alert' : 'status'}
      data-kind={toast.kind}
      onMouseEnter={disarm}
      onMouseLeave={() => {
        disarm();
        arm();
      }}
      onFocus={disarm}
      onBlur={() => {
        disarm();
        arm();
      }}
    >
      <Icon className={styles.icon} size={18} aria-hidden="true" />
      <span className={styles.message}>{toast.message}</span>
      {toast.action && (
        <button
          type="button"
          className={styles.action}
          onClick={() => {
            toast.action?.onClick();
            dismissToast(id);
          }}
        >
          {toast.action.label}
        </button>
      )}
      <button type="button" className={styles.dismiss} aria-label="Dismiss" onClick={() => dismissToast(id)}>
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
