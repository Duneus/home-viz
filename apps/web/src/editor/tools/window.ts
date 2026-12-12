import type { Tool } from './types';

/** WP-20: places a window on a wall (R-23). */
export const windowTool: Tool = {
  id: 'window',
  cursor: () => 'crosshair',
  hint: () => '',
};
