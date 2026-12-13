/**
 * The modal dialogs that are open right now, oldest first. The global keyboard handler consults it: while one is
 * open, shortcuts must not act on the page behind it, and Esc closes the topmost dialog.
 */
interface OpenModal {
  /** Closes the dialog (Esc); `null` while the dialog is not dismissible. */
  requestClose: () => void;
}

const stack: OpenModal[] = [];

/** Registers an open modal; returns the function that unregisters it. */
export function registerModal(modal: OpenModal): () => void {
  stack.push(modal);
  return () => {
    const i = stack.lastIndexOf(modal);
    if (i >= 0) stack.splice(i, 1);
  };
}

export const isModalOpen = (): boolean => stack.length > 0;

/** Asks the topmost modal to close (a no-op for one that is not dismissible). */
export function closeTopModal(): void {
  stack[stack.length - 1]?.requestClose();
}
