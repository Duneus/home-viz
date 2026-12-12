import type { AppStoreApi } from '../../store/store';
import type { ToolContext } from '../tools/types';

type ContextProvider = (store: AppStoreApi) => ToolContext;

const fallbackProvider: ContextProvider = (store) => ({ store, hitTest: () => null, requestText: () => {} });
let provider: ContextProvider = fallbackProvider;

/**
 * The view that owns hit testing and inline text entry (the plan view) installs its `ToolContext` factory here so
 * that keyboard-driven tool calls (`onKeyDown`, `cancel`, `deactivate`) get the same context as pointer events.
 * Returns the function that removes it. Without one, `hitTest` finds nothing and `requestText` does nothing.
 */
export function setToolContextProvider(next: ContextProvider): () => void {
  provider = next;
  return () => {
    if (provider === next) provider = fallbackProvider;
  };
}

export function toolContextFor(store: AppStoreApi): ToolContext {
  return provider(store);
}
