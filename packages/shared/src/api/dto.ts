import type {
  DetectionOutcome,
  DetectionParams,
  HexColor,
  Id,
  IsoDateTime,
  ItemSpec,
  LibraryItem,
  ModelAsset,
  ProjectDoc,
  Quat,
  Vec3,
  ViewState,
} from '@hvm/domain';

export type PlanMime = 'image/png' | 'image/jpeg' | 'image/webp' | 'application/pdf';

export interface ProjectSummary {
  id: Id;
  name: string;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
  thumbnailUrl: string | null;
  hasPlan: boolean;
}
export interface PlanFileDto {
  id: Id;
  originalName: string;
  mime: PlanMime;
  sizeBytes: number;
  originalUrl: string;
  rasterUrl: string;
  widthPx: number;
  heightPx: number;
  originalWidthPx: number;
  originalHeightPx: number;
  pdfPageCount: number | null;
  downscaled: boolean;
}
export interface ProjectBundle {
  project: ProjectSummary;
  doc: ProjectDoc;
  rev: number;
  viewState: ViewState | null;
  plan: PlanFileDto | null;
  modelAssets: ModelAssetDto[]; // every asset referenced by the document's placements
}
export interface SaveDocRequest {
  baseRev: number;
  doc: ProjectDoc;
}
export interface SaveDocResponse {
  rev: number;
  updatedAt: IsoDateTime;
  overwroteNewer: boolean;
}
/**
 * thumbnailUrl rule: catalog/box items -> null (the UI draws the 2D glyph from buildParts);
 * model items -> the asset's thumbnail (thumbs/model-<assetId>.png).
 */
export interface LibraryItemDto extends LibraryItem {
  thumbnailUrl: string | null;
}
export type LibraryItemInput = ItemSpec; // kind 'catalog' | 'box' | 'model' (model => existing modelAssetId)
/** PATCH /api/library/:id: everything except the kind and the model link. */
export type LibraryItemPatch = Partial<Omit<ItemSpec, 'kind' | 'catalogType' | 'modelAssetId'>>;
export interface ModelAssetDto extends ModelAsset {
  fileUrl: string;
  thumbnailUrl: string | null;
}
export interface ModelImportMeta {
  name: string;
  widthCm: number;
  depthCm: number;
  heightCm: number;
  color: HexColor;
  orientation: Quat;
  orientedBBoxM: { min: Vec3; max: Vec3 };
  triangleCount: number;
}
export interface PlanUploadMeta {
  widthPx: number;
  heightPx: number;
  originalWidthPx: number;
  originalHeightPx: number;
  pdfPageCount: number | null;
  downscaled: boolean;
}
export interface DetectionRunInput {
  params: DetectionParams;
  outcome: DetectionOutcome;
  coverage: number;
  durationMs: number;
  wallCount: number;
}

/* ---- Small response wrappers (A§8.7) ---- */
export interface HealthResponse {
  ok: true;
  version: string;
  dataDir: string;
}
export interface ProjectListResponse {
  projects: ProjectSummary[];
}
export interface CreateProjectRequest {
  name: string;
}
export interface RenameProjectRequest {
  name: string;
}
export interface SaveViewStateRequest {
  viewState: ViewState;
}
export interface CreateDetectionRunResponse {
  id: Id;
}
export interface LibraryListResponse {
  items: LibraryItemDto[];
}
export interface LibraryUsageResponse {
  placements: number;
  projects: number;
}
export interface ModelImportResponse {
  asset: ModelAssetDto;
  libraryItem: LibraryItemDto;
}
export interface ModelListResponse {
  assets: ModelAssetDto[];
}

/* ---- Errors (A§8.8) ---- */
export type ApiErrorCode =
  | 'VALIDATION_FAILED'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'PAYLOAD_TOO_LARGE'
  | 'UNSUPPORTED_MEDIA_TYPE'
  | 'FILE_INVALID'
  | 'FORBIDDEN_HOST'
  | 'INTERNAL';
export interface ApiErrorBody {
  error: { code: ApiErrorCode; message: string; details?: unknown };
}
