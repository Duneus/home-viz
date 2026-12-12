import type { Tool } from './types';

/** WP-21: samples wall colours from the full raster bitmap. */
export const eyedropperTool: Tool = {
  id: 'eyedropper',
  cursor: () => 'crosshair',
  hint: () => '',
};
