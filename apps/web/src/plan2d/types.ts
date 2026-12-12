import type { Id, LayoutDiff, ProjectDoc, WallGeometry, Warning } from '@hvm/domain';
import type { ToolOverlay } from '../editor/tools/types';
import type { GestureMeta } from '../store/gesture';
import type { DetectionProposal, RasterHandle, Selection } from '../store/store';
import type { Hit } from './hit';
import type { Viewport } from './viewport';

export interface PlanRenderInput {
  doc: ProjectDoc;
  geometry: WallGeometry;
  layoutId: Id | null;
  step: 'setup' | 'furnish';
  selection: Selection;
  hover: Hit | null;
  warnings: ReadonlyMap<Id, Warning[]>;
  overlay: ToolOverlay | null;
  gestureMeta: GestureMeta | null;
  proposal: DetectionProposal | null;
  showMask: boolean;
  raster: RasterHandle | null;
  planOpacity: number;
  planHidden: boolean;
  cmPerPx: number | null;
  modelNames: ReadonlyMap<Id, string>;
  /** Export only. */
  decor: { labels: boolean; legend: boolean; title: string | null; scaleBar: boolean } | null;
  /** Compare only. */
  diff: LayoutDiff | null;
}

export interface RenderContext {
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  vp: Viewport;
  input: PlanRenderInput;
  pxPerCssPx: number;
}

export interface Layer {
  id: string;
  target: 'raster' | 'scene';
  draw(rc: RenderContext): void;
}
