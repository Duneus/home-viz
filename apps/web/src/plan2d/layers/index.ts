import type { Layer } from '../types';
import { diffLayer } from './diff';
import { dragLabelsLayer } from './dragLabels';
import { exportDecorLayer } from './exportDecor';
import { gridLayer } from './grid';
import { handlesLayer } from './handles';
import { itemsLayer } from './items';
import { maskLayer } from './mask';
import { openingsLayer } from './openings';
import { overlaysLayer } from './overlays';
import { proposalLayer } from './proposal';
import { rasterLayer } from './raster';
import { selectionLayer } from './selection';
import { snapHighlightLayer } from './snapHighlight';
import { suggestedOpeningsLayer } from './suggestedOpenings';
import { wallsLayer } from './walls';

/** Fixed paint order (A§7.6). Created complete by WP-00; owners fill their layer files. */
export const LAYERS: readonly Layer[] = [
  rasterLayer,
  gridLayer,
  wallsLayer,
  openingsLayer,
  suggestedOpeningsLayer,
  proposalLayer,
  maskLayer,
  itemsLayer,
  diffLayer,
  selectionLayer,
  handlesLayer,
  overlaysLayer,
  snapHighlightLayer,
  dragLabelsLayer,
  exportDecorLayer,
];
