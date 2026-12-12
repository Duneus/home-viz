import { notImplemented, type ProjectDoc } from '@hvm/domain';
import type { SaveDocRequest, SaveDocResponse } from '@hvm/shared';
import type { SaveState } from './store';

const WP = 'WP-10a';

export interface AutosaveDeps {
  save(req: SaveDocRequest, signal: AbortSignal): Promise<SaveDocResponse>;
  getDoc(): ProjectDoc;
  getRev(): number;
  setRev(rev: number): void;
  onStatus(s: SaveState): void;
  now(): number;
  setTimeout: typeof setTimeout;
  clearTimeout: typeof clearTimeout;
}

/** Debounce 300 ms / max wait 1 s, single flight, error taxonomy of A§7.4. Unit-tested with fake timers. */
export class AutosaveController {
  constructor(_deps: AutosaveDeps) {
    notImplemented('AutosaveController', WP);
  }
  /** Called on every docVersion change. */
  markDirty(): void {
    notImplemented('AutosaveController.markDirty', WP);
  }
  /** Used by visibilitychange 'hidden' and project close. */
  flushNow(): Promise<void> {
    return notImplemented('AutosaveController.flushNow', WP);
  }
  /** Drives beforeunload. */
  hasUnsaved(): boolean {
    return notImplemented('AutosaveController.hasUnsaved', WP);
  }
  dispose(): void {
    notImplemented('AutosaveController.dispose', WP);
  }
}
