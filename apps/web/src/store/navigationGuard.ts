export interface LeaveGuard {
  hasUnsaved(): boolean;
  flushNow(): Promise<void>;
}

let guard: LeaveGuard | null = null;

/** The open project's autosave. Returns the function that unregisters it (only if it is still the current one). */
export function registerLeaveGuard(next: LeaveGuard): () => void {
  guard = next;
  return () => {
    if (guard === next) guard = null;
  };
}

/**
 * Called by WP-03's router for links, programmatic navigation and browser back/forward (popstate) when leaving the
 * workspace (A§7.4): if there are unsaved edits, flush; if that fails, a "Leave without saving?" dialog decides.
 * `ask` defaults to the browser's confirm dialog.
 */
export async function confirmLeave(ask: (message: string) => boolean = (m) => window.confirm(m)): Promise<boolean> {
  if (!guard?.hasUnsaved()) return true;
  try {
    await guard.flushNow();
    return true;
  } catch {
    return ask('Leave without saving? Your latest changes could not be saved.');
  }
}
