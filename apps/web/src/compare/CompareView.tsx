import type { Id } from '@hvm/domain';

export interface CompareViewProps {
  /** Layouts A and B from `?compare=a,b`. */
  layoutIds: [Id, Id];
}

/** WP-42: two PlanViews with a shared camera, the diff layer and the summary strip (R-60). Placeholder. */
export function CompareView(_props: CompareViewProps) {
  return null;
}
