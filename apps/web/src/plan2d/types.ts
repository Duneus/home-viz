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
  /** Model assets whose file could not be loaded (known once the 3D view has tried); their placements are hatched. */
  missingModels?: ReadonlySet<Id>;
  /** The Measure tool is active: the selected item's clearance labels step aside for its reading. */
  measuring?: boolean;
  /** Export only. */
  decor: { labels: boolean; legend: boolean; title: string | null; scaleBar: boolean } | null;
  /** Compare only. */
  diff: LayoutDiff | null;
  /** Size (raster px) of the hatched placeholder shown when the plan file is missing; null/absent = none. */
  rasterPlaceholder?: { widthPx: number; heightPx: number } | null;
  /** Visible grid spacing in cm (the 5 cm snap grid); null/absent = no grid. */
  gridCm?: number | null;
}

export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/**
 * `ctx` arrives with the transform set to CSS px (`scale(pxPerCssPx)`), so `vp.worldToScreen` results can be drawn
 * directly; call `vp.applyWorldTransform(ctx, pxPerCssPx)` to draw in world cm instead (line widths then need
 * dividing by `vp.pxPerCm`). The renderer saves and restores the context around every layer.
 */
export interface RenderContext {
  ctx: Ctx2D;
  vp: Viewport;
  input: PlanRenderInput;
  pxPerCssPx: number;
}

export interface Layer {
  id: string;
  target: 'raster' | 'scene';
  draw(rc: RenderContext): void;
}
