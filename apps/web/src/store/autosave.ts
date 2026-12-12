import type { ProjectDoc } from '@hvm/domain';
import type { SaveDocRequest, SaveDocResponse } from '@hvm/shared';
import type { SaveState } from './store';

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

export const DEBOUNCE_MS = 300;
export const MAX_WAIT_MS = 1000; // R-02: persisted within 1 s
export const REQUEST_TIMEOUT_MS = 4000; // so the indicator flips within 5 s of a server death
export const BACKOFF_MS = [1000, 2000, 4000, 8000] as const;
export const BACKOFF_CAP_MS = 10_000;

type Timer = ReturnType<typeof setTimeout>;

/** HTTP failures carry a numeric `status` (the API client's error does); anything else is a network failure. */
function httpStatus(e: unknown): number | null {
  const status = (e as { status?: unknown } | null)?.status;
  return typeof status === 'number' ? status : null;
}

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * Debounce 300 ms / max wait 1 s, single flight, error taxonomy of A§7.4 (network, timeout and 5xx retry with
 * backoff forever; 404 stops with `fatal: 'not-found'`; any other 4xx stops until the next document change).
 */
export class AutosaveController {
  private readonly deps: AutosaveDeps;
  private dirty = false;
  private inFlight: Promise<void> | null = null;
  private debounceTimer: Timer | null = null;
  private maxWaitTimer: Timer | null = null;
  private retryTimer: Timer | null = null;
  private attempts = 0;
  private blocked = false; // a deterministic 4xx: no automatic retry
  private disposed = false;
  private state: SaveState = { status: 'saved', lastError: null, dirty: false, lastSavedAt: null, fatal: null };

  constructor(deps: AutosaveDeps) {
    this.deps = deps;
  }

  /** Called on every docVersion change. */
  markDirty(): void {
    if (this.disposed || this.state.fatal) return;
    this.dirty = true;
    this.blocked = false; // the next change after a 4xx retries once
    if (this.state.status === 'retrying') {
      this.emit({ dirty: true }); // the pending retry (or the attempt in flight) carries the latest document
      return;
    }
    this.emit({ status: 'saving', dirty: true, lastError: null });
    this.schedule();
  }

  /**
   * Used by visibilitychange 'hidden', project close and the navigation guard. Resolves once nothing is unsaved;
   * rejects if the document could not be saved right now.
   */
  async flushNow(): Promise<void> {
    if (this.disposed) return;
    this.clearTimers();
    for (let i = 0; i < 2; i++) {
      if (this.inFlight) await this.inFlight;
      if (!this.dirty) return;
      if (this.state.fatal) break;
      this.clearTimers();
      this.blocked = false;
      await this.send();
    }
    if (this.dirty) throw new Error(this.state.lastError ?? 'The project could not be saved');
  }

  /** Drives beforeunload. */
  hasUnsaved(): boolean {
    return this.dirty || this.inFlight !== null;
  }

  dispose(): void {
    this.disposed = true;
    this.clearTimers();
  }

  private emit(patch: Partial<SaveState>): void {
    this.state = { ...this.state, ...patch };
    this.deps.onStatus(this.state);
  }

  private clearTimers(): void {
    for (const t of [this.debounceTimer, this.maxWaitTimer, this.retryTimer]) {
      if (t !== null) this.deps.clearTimeout(t);
    }
    this.debounceTimer = this.maxWaitTimer = this.retryTimer = null;
  }

  private schedule(): void {
    if (this.debounceTimer !== null) this.deps.clearTimeout(this.debounceTimer);
    this.debounceTimer = this.deps.setTimeout(() => this.fire(), DEBOUNCE_MS);
    this.maxWaitTimer ??= this.deps.setTimeout(() => this.fire(), MAX_WAIT_MS);
  }

  private fire(): void {
    this.clearTimers();
    if (this.inFlight || this.disposed) return; // the completion handler schedules the follow-up
    void this.send();
  }

  private send(): Promise<void> {
    const doc = this.deps.getDoc();
    const controller = new AbortController();
    const timeout = this.deps.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    // While backing off, the indicator stays on "Not saved - retrying" instead of flickering on every attempt.
    this.emit(this.state.status === 'retrying' ? { dirty: true } : { status: 'saving', dirty: true });
    const flight = this.deps
      .save({ baseRev: this.deps.getRev(), doc }, controller.signal)
      .then(
        (res) => this.onSaved(res, doc),
        (e: unknown) => this.onFailed(e),
      )
      .finally(() => {
        this.deps.clearTimeout(timeout);
        this.inFlight = null;
      });
    this.inFlight = flight;
    return flight;
  }

  private onSaved(res: SaveDocResponse, sent: ProjectDoc): void {
    this.deps.setRev(res.rev);
    this.attempts = 0;
    if (this.disposed) return;
    if (this.deps.getDoc() !== sent) {
      this.emit({ status: 'saving', lastError: null, lastSavedAt: this.deps.now(), dirty: true });
      this.schedule(); // one follow-up save of the latest document
      return;
    }
    this.dirty = false;
    this.emit({ status: 'saved', lastError: null, lastSavedAt: this.deps.now(), dirty: false });
  }

  private onFailed(e: unknown): void {
    if (this.disposed) return;
    const status = httpStatus(e);
    const lastError = messageOf(e);
    if (status === 404) {
      this.dirty = true;
      this.emit({ status: 'error', lastError, dirty: true, fatal: 'not-found' });
    } else if (status !== null && status >= 400 && status < 500) {
      this.blocked = true;
      this.emit({ status: 'error', lastError, dirty: true });
    } else {
      const delay = this.attempts < BACKOFF_MS.length ? (BACKOFF_MS[this.attempts] ?? BACKOFF_CAP_MS) : BACKOFF_CAP_MS;
      this.attempts += 1;
      this.emit({ status: 'retrying', lastError, dirty: true });
      this.retryTimer = this.deps.setTimeout(() => {
        this.retryTimer = null;
        if (!this.blocked && !this.inFlight && !this.disposed) void this.send();
      }, delay);
    }
  }
}
