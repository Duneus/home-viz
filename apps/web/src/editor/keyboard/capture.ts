/** Handler of the modal capture stack. true = the key was consumed. */
export type KeyCaptureHandler = (e: KeyboardEvent) => boolean;

const stack: KeyCaptureHandler[] = [];

/**
 * Push a modal key handler (walk mode takes everything except Esc; an active wall chain takes digits, Backspace,
 * Enter). Returns the function that removes it. Handlers are offered each key from the newest to the oldest until
 * one consumes it; a key nobody consumes continues to the tool and the shortcut table.
 */
export function pushCapture(handler: KeyCaptureHandler): () => void {
  stack.push(handler);
  return () => {
    const i = stack.lastIndexOf(handler);
    if (i >= 0) stack.splice(i, 1);
  };
}

/** Offers the key to the stack; true if a handler consumed it. */
export function runCaptures(e: KeyboardEvent): boolean {
  for (let i = stack.length - 1; i >= 0; i--) {
    const handler = stack[i];
    if (handler?.(e)) return true;
  }
  return false;
}
