/**
 * Where floating UI (menus, tooltips) mounts. A modal `<dialog>` puts everything outside it behind the top layer
 * and inert, so floating UI opened from inside a dialog must live inside that dialog.
 */
export function floatingRoot(anchor: Element | null): HTMLElement {
  return anchor?.closest<HTMLElement>('dialog[open]') ?? document.body;
}

/** Keeps a floating box of `size` inside the viewport, preferring `preferred`. */
export function clampToViewport(
  preferred: { left: number; top: number },
  size: { width: number; height: number },
  margin = 8,
): { left: number; top: number } {
  const maxLeft = Math.max(margin, window.innerWidth - size.width - margin);
  const maxTop = Math.max(margin, window.innerHeight - size.height - margin);
  return {
    left: Math.min(Math.max(margin, preferred.left), maxLeft),
    top: Math.min(Math.max(margin, preferred.top), maxTop),
  };
}
