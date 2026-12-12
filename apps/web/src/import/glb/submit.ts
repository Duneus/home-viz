import type { Box3Like, DimsCm, Quat } from '@hvm/domain';
import type { ModelImportMeta, ModelImportResponse } from '@hvm/shared';
import { importModel } from '../../api/endpoints';

export interface SubmitInput {
  file: File;
  name: string;
  color: string;
  dims: DimsCm;
  orientation: Quat;
  orientedBoxM: Box3Like;
  triangleCount: number;
  /** 256 px preview picture, when the preview could be captured. */
  thumb: Blob | null;
}

/** `POST /api/models` body: `meta` first (the server validates it before streaming a byte of the file), then the files. */
export function buildImportForm(input: SubmitInput): FormData {
  const meta: ModelImportMeta = {
    name: input.name,
    widthCm: input.dims.widthCm,
    depthCm: input.dims.depthCm,
    heightCm: input.dims.heightCm,
    color: input.color,
    orientation: input.orientation,
    orientedBBoxM: { min: input.orientedBoxM.min, max: input.orientedBoxM.max },
    triangleCount: input.triangleCount,
  };
  const form = new FormData();
  form.append('meta', JSON.stringify(meta));
  form.append('file', input.file, input.file.name);
  if (input.thumb) form.append('thumb', input.thumb, 'thumb.png');
  return form;
}

/** Stores the model: one ModelAsset plus one library item (kind 'model'). Throws `ApiError` (message is user-facing). */
export const submitModel = (input: SubmitInput): Promise<ModelImportResponse> => importModel(buildImportForm(input));
