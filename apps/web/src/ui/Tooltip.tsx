import {
  cloneElement,
  type ReactElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { clampToViewport, floatingRoot } from './portal';
import styles from './Tooltip.module.css';

export interface TooltipProps {
  /** The text to show. Falsy text disables the tooltip (e.g. "enabled" tools have no reason to explain). */
  text: string | null | undefined;
  /** One focusable child. Disabled buttons work too: they are wrapped so hover still reaches the tooltip. */
  children: ReactElement<{ 'aria-describedby'?: string }>;
  placement?: 'top' | 'bottom';
  /** Hover delay before showing (focus shows immediately). */
  delayMs?: number;
}

/** A hover/focus tooltip (R-14: disabled tools explain why). Esc dismisses it. */
export function Tooltip({ text, children, placement = 'top', delayMs = 350 }: TooltipProps) {
  const [visible, setVisible] = useState(false);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const id = useId();

  const hide = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setVisible(false);
  }, []);
  const showSoon = (delay: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setVisible(true), delay);
  };

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && hide();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [visible, hide]);

  if (!text) return children;
  const describedBy = visible ? id : undefined;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the wrapper only observes hover/focus of its child
    <span
      ref={wrapRef}
      className={styles.wrap}
      onMouseEnter={() => showSoon(delayMs)}
      onMouseLeave={hide}
      onFocus={() => showSoon(0)}
      onBlur={hide}
      onPointerDown={hide}
    >
      {cloneElement(children, { 'aria-describedby': describedBy ?? children.props['aria-describedby'] })}
      {visible && wrapRef.current && (
        <TooltipBubble id={id} text={text} anchor={wrapRef.current} placement={placement} />
      )}
    </span>
  );
}

function TooltipBubble({
  id,
  text,
  anchor,
  placement,
}: {
  id: string;
  text: string;
  anchor: HTMLElement;
  placement: 'top' | 'bottom';
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const a = anchor.getBoundingClientRect();
    const size = { width: el.offsetWidth, height: el.offsetHeight };
    const gap = 6;
    const wantTop = a.top - size.height - gap;
    const top = placement === 'top' && wantTop >= 8 ? wantTop : a.bottom + gap;
    setPos(clampToViewport({ left: a.left + a.width / 2 - size.width / 2, top }, size));
  }, [anchor, placement]);

  return createPortal(
    <div
      ref={ref}
      id={id}
      role="tooltip"
      className={styles.bubble}
      style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? 'visible' : 'hidden' }}
    >
      {text}
    </div>,
    floatingRoot(anchor),
  );
}
