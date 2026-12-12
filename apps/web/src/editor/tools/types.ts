import type { DrawSnapTarget, Id, OpeningType, Vec2 } from '@hvm/domain';
import type { Hit } from '../../plan2d/hit';
import type { AppState, AppStoreApi, ToolId } from '../../store/store';

export interface PointerInput {
  world: Vec2; // world cm (raster px before calibration)
  screen: Vec2; // CSS px in the view
  button: 0 | 1 | 2;
  shift: boolean;
  alt: boolean;
  mod: boolean;
  cmPerScreenPx: number;
  view: '2d' | '3d';
}

export interface ToolContext {
  store: AppStoreApi;
  hitTest(world: Vec2, tolPx?: number): Hit | null;
  /** Inline length entry. */
  requestText(opts: { anchor: Vec2; initial: string; onCommit(v: string): void }): void;
}

export interface Tool {
  id: ToolId;
  cursor(s: AppState): string;
  /** Bottom-of-canvas hint (§5.2). */
  hint(s: AppState): string;
  onPointerDown?(i: PointerInput, c: ToolContext): void;
  onPointerMove?(i: PointerInput, c: ToolContext): void;
  onPointerUp?(i: PointerInput, c: ToolContext): void;
  onDoubleClick?(i: PointerInput, c: ToolContext): void;
  /** No button pressed. */
  onHover?(i: PointerInput, c: ToolContext): void;
  /** true = consumed (modal capture). */
  onKeyDown?(e: KeyboardEvent, c: ToolContext): boolean;
  /** true = had something to cancel. */
  cancel?(c: ToolContext): boolean;
  deactivate?(c: ToolContext): void;
}

/**
 * Step-specific behaviour of the Select tool. `select.ts` (WP-10b) hit-tests and dispatches to the structure
 * delegate (Plan setup, WP-20) or the items delegate (Furnish, WP-30); each owns its gestures.
 */
export type SelectDelegate = Omit<Tool, 'id'>;

export type ToolOverlay =
  | { kind: 'calibrate'; p1: Vec2 | null; cursor: Vec2 | null }
  | { kind: 'measure'; a: Vec2 | null; b: Vec2 | null; snapped: boolean }
  | { kind: 'wall-chain'; points: Vec2[]; cursor: Vec2 | null; snap: DrawSnapTarget | null; typed: string }
  | { kind: 'opening-preview'; wallId: Id; offsetCm: number; type: OpeningType }
  | { kind: 'marquee'; a: Vec2; b: Vec2 }
  | { kind: 'region'; a: Vec2; b: Vec2 };

export type ToolOverlayOf<K extends ToolOverlay['kind']> = Extract<ToolOverlay, { kind: K }>;
