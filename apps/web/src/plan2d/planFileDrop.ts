/**
 * A plan file dropped on the canvas. The import flow (WP-10c) installs its handler when it mounts; until then the plan
 * view only keeps the browser from navigating to the dropped file.
 */
let handler: ((file: File) => void) | null = null;

export function setPlanFileDropHandler(next: (file: File) => void): () => void {
  handler = next;
  return () => {
    if (handler === next) handler = null;
  };
}

/** True when a handler took the file. */
export function dropPlanFile(file: File): boolean {
  if (!handler) return false;
  handler(file);
  return true;
}
