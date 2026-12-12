import type { Id } from '@hvm/domain';

export interface PlanViewProps {
  /** Compare panes pass a layout override; the main view uses the active layout. */
  layoutId?: Id | null;
}

/** WP-10b: two stacked canvases (raster + scene) and the DOM overlay. Scaffold: renders an empty container. */
export function PlanView(_props: PlanViewProps) {
  return <div data-testid="plan-view" />;
}
