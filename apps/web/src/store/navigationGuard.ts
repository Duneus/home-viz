/**
 * Called by WP-03's router for links, programmatic navigation and browser back/forward (popstate) when leaving the
 * workspace. WP-10a implements it: if `hasUnsaved()`, `await flushNow()`; if that fails, a "Leave without saving?"
 * dialog decides. Scaffold stub: nothing is open yet, so leaving is always allowed.
 */
export function confirmLeave(): Promise<boolean> {
  return Promise.resolve(true);
}
