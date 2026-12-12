import type { ComponentType } from 'react';
import type { AppState } from '../../store/store';
import { OpeningInspector } from './OpeningInspector';
import { PlacementInspector } from './PlacementInspector';
import { ProjectSettings } from './ProjectSettings';
import { WallInspector } from './WallInspector';

export interface InspectorSection {
  id: 'wall' | 'opening' | 'placement' | 'project';
  /** The section is shown when this returns true; several sections may apply at once. */
  applies(s: AppState): boolean;
  /** Reads the store itself (useAppStore); takes no props. */
  Component: ComponentType;
}

/** Inspector sections in display order. Created complete by WP-00; owners fill the component files. */
export const INSPECTOR_SECTIONS: readonly InspectorSection[] = [
  {
    id: 'wall',
    applies: (s) => s.selection.kind === 'structure' && s.selection.wallIds.length > 0,
    Component: WallInspector,
  },
  {
    id: 'opening',
    applies: (s) => s.selection.kind === 'structure' && s.selection.openingIds.length > 0,
    Component: OpeningInspector,
  },
  {
    id: 'placement',
    applies: (s) => s.selection.kind === 'items' && s.selection.placementIds.length > 0,
    Component: PlacementInspector,
  },
  { id: 'project', applies: (s) => s.selection.kind === 'none', Component: ProjectSettings },
];
