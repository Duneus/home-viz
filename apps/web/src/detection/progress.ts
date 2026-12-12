import type { StageName } from '@hvm/domain';

/**
 * The stages of `runDetection` in the order they report completion, with their rough share of the run and a plain
 * description of the work (R-15 progress). `onProgress(stage, 1)` fires when a stage has FINISHED, so the label shown
 * for a report is the activity of the stage after it.
 */
const STAGES: readonly { stage: StageName; weight: number; activity: string }[] = [
  { stage: 'resample', weight: 6, activity: 'Separating ink from paper' },
  { stage: 'binarize', weight: 6, activity: 'Closing hatch lines' },
  { stage: 'consolidate', weight: 6, activity: 'Removing specks' },
  { stage: 'despeckle', weight: 3, activity: 'Finding wall bands' },
  { stage: 'wallMask', weight: 18, activity: 'Measuring the plan angle' },
  { stage: 'orientation', weight: 4, activity: 'Tracing wall centre-lines' },
  { stage: 'skeleton', weight: 14, activity: 'Following the lines' },
  { stage: 'trace', weight: 5, activity: 'Fitting wall segments' },
  { stage: 'segments', weight: 8, activity: 'Merging segments and bridging gaps' },
  { stage: 'merge', weight: 6, activity: 'Joining corners' },
  { stage: 'join', weight: 7, activity: 'Scoring the result' },
  { stage: 'score', weight: 5, activity: 'Checking against existing walls' },
  { stage: 'additive', weight: 2, activity: 'Finishing' },
];

const TOTAL = STAGES.reduce((sum, s) => sum + s.weight, 0);
/** Until the result message arrives the bar never claims to be done. */
const CEILING = 0.97;

export const FIRST_ACTIVITY = 'Reading the plan image';

/** What is being worked on after `stage` finished. */
export function activityAfter(stage: StageName): string {
  const i = STAGES.findIndex((s) => s.stage === stage);
  return STAGES[i]?.activity ?? FIRST_ACTIVITY;
}

/**
 * Maps "stage finished" reports to a fraction of the whole run. Monotone: the 'auto' style analyses twice (filled,
 * then outlined) and repeats the later stages, which must not move the bar backwards.
 */
export function createProgressMapper(): (stage: StageName, fraction: number) => number {
  let best = 0;
  return (stage, fraction) => {
    let before = 0;
    for (const s of STAGES) {
      if (s.stage === stage) {
        const f = Math.min(1, Math.max(0, fraction));
        best = Math.max(best, Math.min(CEILING, (before + s.weight * f) / TOTAL));
        return best;
      }
      before += s.weight;
    }
    return best;
  };
}
