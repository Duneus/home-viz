export type Id = string; // UUID v4
export type IsoDateTime = string; // new Date().toISOString()
export type HexColor = string; // '#rrggbb', lower-case
export interface Vec2 {
  x: number;
  y: number;
}
export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number]; // x, y, z, w (three.js order)

export const DOC_SCHEMA_VERSION = 1 as const;

/** The undoable, autosaved per-project document (R-05a). One JSON blob in SQLite. */
export interface ProjectDoc {
  schemaVersion: typeof DOC_SCHEMA_VERSION;
  settings: ProjectSettings;
  calibration: Calibration | null; // null => gating per R-14
  walls: Record<Id, Wall>;
  openings: Record<Id, Opening>;
  layouts: Record<Id, Layout>; // always >= 1
  placements: Record<Id, Placement>; // all layouts, flat; filter by layoutId
}

export interface ProjectSettings {
  defaultWallHeightCm: number; // 260 - new walls only (R-22)
  defaultWallThicknessCm: number; // 12 - first detection Accept sets the median
  dominantAngleDeg: number; // 0, in [0, 90) - first detection Accept sets it
  firstDetectionAccepted: boolean; // false - guards "first Accept only" (§4.7)
  floorColor: HexColor; // '#d8d2c8'
  floorShowsPlan: boolean; // true - R-53 toggle: plan texture on the 3D floor vs solid floorColor
  planOpacitySetup: number; // 1.0
  planOpacityFurnish: number; // 0.5
  shadows: boolean; // true
  cutaway: boolean; // false
}

export interface Calibration {
  p1: Vec2; // working-raster px (continuous, §2)
  p2: Vec2;
  lengthCm: number; // > 0
} // cmPerPx is derived: cmPerPx(cal)

export type WallSource = 'auto' | 'manual';
export interface Wall {
  id: Id;
  a: Vec2; // world cm, centre-line start
  b: Vec2; // world cm, centre-line end
  thicknessCm: number; // [2, 100]
  heightCm: number; // [50, 500]
  source: WallSource; // provenance only
  confidence: number | null; // detection confidence, provenance only
  detectionRunId: Id | null;
}

export type OpeningType = 'door' | 'window' | 'passage';
export interface Opening {
  id: Id;
  wallId: Id;
  type: OpeningType;
  status: 'suggested' | 'confirmed';
  offsetCm: number; // distance from wall.a to the opening centre along the centre-line
  widthCm: number;
  heightCm: number; // door 205, window 120, passage 205
  sillCm: number; // door/passage 0, window 90
  hinge: 'start' | 'end'; // §2.1c
  swing: 'left' | 'right'; // §2.1c (left normal = (d.y, -d.x))
  guessedType: 'door' | 'window' | null; // R-21 Should hint
}

export interface Layout {
  id: Id;
  name: string;
  sortOrder: number;
  createdAt: IsoDateTime;
}

export type ItemKind = 'catalog' | 'box' | 'model';
export type CatalogType =
  | 'double-bed'
  | 'single-bed'
  | 'sofa'
  | 'armchair'
  | 'wardrobe'
  | 'chest-of-drawers'
  | 'bookshelf'
  | 'tv-stand'
  | 'dining-table'
  | 'chair'
  | 'desk'
  | 'fridge'
  | 'kitchen-cabinet'
  | 'washing-machine'
  | 'bathtub'
  | 'toilet'
  | 'wash-basin'
  | 'rug'
  | 'plant';

/** Everything that defines an item, shared by placements and library items (snapshot semantics, R-34). */
export interface ItemSpec {
  name: string; // 1-80 chars
  kind: ItemKind;
  catalogType: CatalogType | null; // non-null iff kind === 'catalog'
  modelAssetId: Id | null; // non-null iff kind === 'model'
  widthCm: number; // W [10, 2000] along local x
  depthCm: number; // D [10, 2000] along local y (front = +y)
  heightCm: number; // H [1, 500]
  elevationCm: number; // [0, 300]
  color: HexColor;
  collides: boolean; // false => excluded from all warnings (R-32)
  notes: string;
}

export interface Placement extends ItemSpec {
  id: Id;
  layoutId: Id;
  lineageId: Id; // R-60
  libraryItemId: Id | null; // provenance only
  xCm: number; // footprint centre, world cm
  yCm: number;
  rotationDeg: number; // [0, 360), clockwise on screen (§2)
  lockProportions: boolean; // default: kind === 'model'
  locked: boolean; // R-40
  sortIndex: number; // draw order; CSV/legend '#' order
}

/* ---- Global, server-owned entities (outside history) ---- */
export interface LibraryItem extends ItemSpec {
  id: Id;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}
export interface ModelAsset {
  id: Id;
  originalName: string;
  format: 'glb' | 'gltf';
  sizeBytes: number;
  sha256: string;
  orientation: Quat; // one of ORIENTATIONS (A§4.8)
  orientedBBoxM: { min: Vec3; max: Vec3 }; // after orientation, before normalization
  triangleCount: number;
  createdAt: IsoDateTime;
}

/* ---- View state: persisted, never in history (R-05c) ---- */
export interface Camera2D {
  cx: number;
  cy: number;
  zoom: number;
} // centre in working-raster px; zoom = CSS px per raster px
export interface Camera3D {
  position: Vec3;
  target: Vec3;
} // metres, three.js frame
export interface ViewState {
  step: 'setup' | 'furnish';
  viewMode: '2d' | 'split' | '3d';
  activeLayoutId: Id | null;
  camera2D: Camera2D | null; // null => fit on open
  camera3D: Camera3D | null; // null => isometric preset
  planHidden: boolean; // R-26 hide toggle
}
export interface AppSettings {
  snapping: boolean;
  grid: boolean;
  splitRatio: number;
}
