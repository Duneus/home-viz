import type { Clearance, DrawSnapTarget, Id, ItemSnapResult, ProjectDoc, Warning } from '@hvm/domain';

/** Gesture = { op, preview }: both views render `gesture.preview ?? doc` (A§7.3). */
export interface GestureInit {
  kind: 'item-drag' | 'item-rotate' | 'wall-endpoint' | 'wall-body' | 'opening-move' | 'opening-resize' | 'item-drop'; // drag from Items panel
  label: string; // history label on commit
  subjectIds: Id[];
}
export interface GestureMeta {
  snap: ItemSnapResult | DrawSnapTarget | null; // highlighted edge/face
  clearances: Clearance[]; // R-51 labels (rendered by the 2D view for any origin)
  warnings: Warning[]; // dragged items only (<= 4 ms)
  sourceView: '2d' | '3d';
}
export interface Gesture extends GestureInit {
  op: (d: ProjectDoc) => void;
  preview: ProjectDoc;
  meta: GestureMeta;
}
