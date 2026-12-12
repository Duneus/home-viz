import type { AppSettings, Id, IsoDateTime, OpeningType, ProjectDoc, ProjectSettings, ViewState } from './types';
import { DOC_SCHEMA_VERSION } from './types';

export const DEFAULT_SETTINGS: ProjectSettings = {
  defaultWallHeightCm: 260,
  defaultWallThicknessCm: 12,
  dominantAngleDeg: 0,
  firstDetectionAccepted: false,
  floorColor: '#d8d2c8',
  floorShowsPlan: true,
  planOpacitySetup: 1,
  planOpacityFurnish: 0.5,
  shadows: true,
  cutaway: false,
};

export const DEFAULT_VIEW_STATE: ViewState = {
  step: 'setup',
  viewMode: 'split',
  activeLayoutId: null,
  camera2D: null,
  camera3D: null,
  planHidden: false,
};

export const DEFAULT_APP_SETTINGS: AppSettings = { snapping: true, grid: false, splitRatio: 0.5 };

export interface OpeningDefaults {
  widthCm: number;
  heightCm: number;
  sillCm: number;
}

export const OPENING_DEFAULTS: Readonly<Record<OpeningType, OpeningDefaults>> = {
  door: { widthCm: 80, heightCm: 205, sillCm: 0 },
  window: { widthCm: 120, heightCm: 120, sillCm: 90 },
  passage: { widthCm: 90, heightCm: 205, sillCm: 0 },
};

/** A new project document: no walls, no calibration, one layout. Ids and timestamps come from the caller. */
export function createDefaultDoc(args: { layoutId: Id; layoutName?: string; createdAt: IsoDateTime }): ProjectDoc {
  return {
    schemaVersion: DOC_SCHEMA_VERSION,
    settings: { ...DEFAULT_SETTINGS },
    calibration: null,
    walls: {},
    openings: {},
    layouts: {
      [args.layoutId]: {
        id: args.layoutId,
        name: args.layoutName ?? 'Layout 1',
        sortOrder: 0,
        createdAt: args.createdAt,
      },
    },
    placements: {},
  };
}
