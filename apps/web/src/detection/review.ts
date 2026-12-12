import type { Wall } from '@hvm/domain';
import { selectCmPerPx } from '../store/selectors';
import type { AppStoreApi, ToolId } from '../store/store';
import { lowConfidenceWalls } from './proposal';
import { discardProposal, startDetection } from './session';

/** Opens the dialog (optionally straight into a tool) to run again with other settings. */
export function openDetectionDialog(store: AppStoreApi, tool: ToolId = 'select'): void {
  const s = store.getState();
  s.setDetectionUi({ dialogOpen: true });
  s.setTool(tool);
}

/** "Draw walls manually": the proposal goes, the wall tool comes. */
export function drawManually(store: AppStoreApi): void {
  discardProposal(store);
  const s = store.getState();
  s.setDetectionUi({ dialogOpen: false });
  s.setTool('wall');
}

/** Raise the sensitivity one step and run again (the failed-outcome suggestion). */
export function raiseSensitivityAndRerun(store: AppStoreApi): void {
  const s = store.getState();
  const { draftParams } = s.detectionUi;
  const sensitivity = Math.min(2, draftParams.sensitivity + 1) as typeof draftParams.sensitivity;
  s.setDetectionUi({ dialogOpen: true, draftParams: { ...draftParams, sensitivity } });
  startDetection(store);
}

/** Selects the wall and centres the plan on it (zooming in only as far as needed to see it well). */
export function focusWall(store: AppStoreApi, wall: Wall): void {
  const s = store.getState();
  const scale = selectCmPerPx(s);
  s.setSelection({ kind: 'structure', wallIds: [wall.id], openingIds: [] });
  if (scale === null) return;
  const lengthCm = Math.hypot(wall.b.x - wall.a.x, wall.b.y - wall.a.y);
  const spanPx = Math.max(lengthCm * 1.8, 400) / scale;
  const zoom = Math.max(s.view.camera2D?.zoom ?? 0, 600 / spanPx);
  s.setCamera2D({ cx: (wall.a.x + wall.b.x) / 2 / scale, cy: (wall.a.y + wall.b.y) / 2 / scale, zoom });
}

/** Next/Prev through the low-confidence walls (R-17); the index starts at -1 ("none visited yet"). */
export function stepLowConfidence(store: AppStoreApi, direction: 1 | -1): void {
  const s = store.getState();
  const walls = lowConfidenceWalls(s.doc);
  if (walls.length === 0) return;
  const current = Math.min(s.detectionUi.reviewIndex ?? -1, walls.length - 1);
  const next = direction === 1 ? (current + 1) % walls.length : (current <= 0 ? walls.length : current) - 1;
  s.setDetectionUi({ reviewIndex: next });
  const wall = walls[next];
  if (wall) focusWall(store, wall);
}
