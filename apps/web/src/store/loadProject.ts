import { type Id, notImplemented } from '@hvm/domain';
import type { AppStoreApi } from './store';

/**
 * Loads the ProjectBundle (doc migrated on read, modelAssets of its placements), creates the store, starts the
 * raster load, autosave and view-state persistence, and registers the store test hooks.
 */
export const loadProject: (projectId: Id) => Promise<AppStoreApi> = () => notImplemented('loadProject', 'WP-10a');
