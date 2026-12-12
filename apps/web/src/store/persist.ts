type Timer = ReturnType<typeof setTimeout>;

export interface DebouncedPusherDeps<T> {
  put(value: T): Promise<void>;
  delayMs: number;
  setTimeout: typeof setTimeout;
  clearTimeout: typeof clearTimeout;
}

export interface DebouncedPusher<T> {
  schedule(value: T): void;
  /** Sends the pending value now (best effort). */
  flush(): void;
  /** Flushes, then ignores further values. */
  dispose(): void;
}

/**
 * Debounced fire-and-forget PUT with one retry (A§7.4: view state and app settings). No indicator; a failure is
 * retried once after the delay, then dropped. A newer value supersedes a failed one.
 */
export function createDebouncedPusher<T>(deps: DebouncedPusherDeps<T>): DebouncedPusher<T> {
  let pending: { value: T } | null = null;
  let timer: Timer | null = null;
  let disposed = false;

  const send = (value: T, retriesLeft: number): void => {
    deps.put(value).catch(() => {
      if (retriesLeft === 0 || disposed) return;
      deps.setTimeout(() => {
        if (pending === null) send(value, retriesLeft - 1);
      }, deps.delayMs);
    });
  };

  const flush = (): void => {
    if (timer !== null) deps.clearTimeout(timer);
    timer = null;
    if (pending === null) return;
    const { value } = pending;
    pending = null;
    send(value, 1);
  };

  return {
    schedule(value) {
      if (disposed) return;
      pending = { value };
      if (timer !== null) deps.clearTimeout(timer);
      timer = deps.setTimeout(flush, deps.delayMs);
    },
    flush,
    dispose() {
      flush();
      disposed = true;
    },
  };
}
