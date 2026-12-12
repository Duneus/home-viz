import type { ToolId } from '../../store/store';
import { calibrateTool } from './calibrate';
import { detectRegionTool } from './detectRegion';
import { doorTool } from './door';
import { eyedropperTool } from './eyedropper';
import { measureTool } from './measure';
import { panTool } from './pan';
import { selectTool } from './select';
import type { Tool } from './types';
import { wallTool } from './wall';
import { windowTool } from './window';

/** Every tool, created complete by WP-00. Owners fill the implementation file each entry imports. */
export const TOOLS: Readonly<Record<ToolId, Tool>> = {
  select: selectTool,
  pan: panTool,
  calibrate: calibrateTool,
  wall: wallTool,
  door: doorTool,
  window: windowTool,
  measure: measureTool,
  'detect-region': detectRegionTool,
  eyedropper: eyedropperTool,
};

export function toolFor(id: ToolId): Tool {
  return TOOLS[id];
}
