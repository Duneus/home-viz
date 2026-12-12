import type { Id } from '@hvm/domain';
import type { AppStoreApi } from '../../store/store';
import type { Ray3 } from './types';

/** 3D drop for R-33 (drag from the Items panel onto the canvas). WP-30 implements it; no-op until then. */
export function handleSceneDrop(_e: DragEvent, _ctx: { store: AppStoreApi; ray: Ray3; layoutId: Id | null }): void {}
