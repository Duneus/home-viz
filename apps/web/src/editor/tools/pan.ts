import type { Tool } from './types';

/** WP-10b: drag/Space-hold panning. */
export const panTool: Tool = {
  id: 'pan',
  cursor: () => 'grab',
  hint: () => '',
};
