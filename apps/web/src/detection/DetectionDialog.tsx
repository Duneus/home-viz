import type { DetectionParams, Rgb } from '@hvm/domain';
import { createPortal } from 'react-dom';
import { selectCmPerPx } from '../store/selectors';
import { useAppStore, useAppStoreApi } from '../store/store';
import { Button } from '../ui/Button';
import { Crop, Pipette, X } from '../ui/icons';
import styles from './Detection.module.css';
import { activityAfter, FIRST_ACTIVITY } from './progress';
import { isWholePlan } from './roi';
import { cancelDetection, startDetection } from './session';
import { usePlanDock } from './usePlanDock';

const SENSITIVITY_LABEL: Record<DetectionParams['sensitivity'], string> = {
  [-2]: '-2, much stricter',
  [-1]: '-1, stricter',
  0: '0, default',
  1: '+1, more permissive',
  2: '+2, much more permissive',
};

const rgbCss = (c: Rgb) => `rgb(${c[0]} ${c[1]} ${c[2]})`;
const metres = (px: number, cmPerPx: number) => ((px * cmPerPx) / 100).toFixed(1);

/** Thickness problems the Run button must not ignore (the pipeline would silently repair them). */
export function thicknessProblem(min: number, max: number): string | null {
  if (!(min >= 2)) return 'The thinnest wall must be at least 2 cm.';
  if (!(max > min)) return 'The thickest wall must be larger than the thinnest.';
  return null;
}

/**
 * R-16: region, optional wall colour, Advanced parameters, Run; while running a progress bar and Cancel (R-15). Not
 * modal: the region is drawn and the colour picked on the plan behind it.
 */
export function DetectionDialog() {
  const store = useAppStoreApi();
  const dock = usePlanDock();
  const open = useAppStore((s) => s.detectionUi.dialogOpen);
  const status = useAppStore((s) => s.detectionUi.status);
  const progress = useAppStore((s) => s.detectionUi.progress);
  const params = useAppStore((s) => s.detectionUi.draftParams);
  const tool = useAppStore((s) => s.tool);
  const plan = useAppStore((s) => s.plan);
  const cmPerPx = useAppStore(selectCmPerPx);
  const rasterReady = useAppStore((s) => s.rasterStatus === 'ready');
  if (!open || !dock || !plan || cmPerPx === null) return null;

  const running = status === 'running';
  const set = (patch: Partial<DetectionParams>) =>
    store.getState().setDetectionUi({ draftParams: { ...params, ...patch } });
  const whole = isWholePlan(params.roiPx, plan);
  const problem = thicknessProblem(params.minThicknessCm, params.maxThicknessCm);
  const percent = Math.round((progress?.fraction ?? 0) * 100);

  return createPortal(
    <section className={styles.card} style={{ order: 1 }} aria-label="Detect walls" data-testid="detect-dialog">
      <div className={styles.header}>
        <h2 className={styles.title}>Detect walls</h2>
        <Button
          variant="ghost"
          size="sm"
          aria-label="Close"
          data-testid="detect-close"
          disabled={running}
          onClick={() => store.getState().setDetectionUi({ dialogOpen: false })}
        >
          <X size={16} aria-hidden="true" />
        </Button>
      </div>

      <fieldset disabled={running} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        <div className={styles.section} style={{ marginTop: 0 }}>
          <span className={styles.label}>1. Where are the walls?</span>
          <p className={styles.muted} data-testid="detect-region-summary">
            {whole
              ? `Searching the whole plan (${metres(params.roiPx.width, cmPerPx)} x ${metres(params.roiPx.height, cmPerPx)} m)`
              : `Searching a ${metres(params.roiPx.width, cmPerPx)} x ${metres(params.roiPx.height, cmPerPx)} m region`}
          </p>
          <div className={styles.row} style={{ marginTop: 6 }}>
            <Button
              size="sm"
              icon={<Crop size={15} aria-hidden="true" />}
              data-testid="detect-draw-region"
              aria-pressed={tool === 'detect-region'}
              onClick={() => store.getState().setTool('detect-region')}
            >
              {tool === 'detect-region' ? 'Drag on the plan…' : 'Choose a region'}
            </Button>
            {!whole && (
              <Button
                size="sm"
                variant="ghost"
                data-testid="detect-whole-plan"
                onClick={() => set({ roiPx: { x: 0, y: 0, width: plan.widthPx, height: plan.heightPx } })}
              >
                Use the whole plan
              </Button>
            )}
          </div>
        </div>

        <div className={styles.section}>
          <span className={styles.label}>2. Wall colour (optional)</span>
          <p className={styles.muted}>
            Pick it when walls touch shaded areas of a similar tone, or the plan is coloured.
          </p>
          <div className={styles.row} style={{ marginTop: 6 }}>
            <Button
              size="sm"
              icon={<Pipette size={15} aria-hidden="true" />}
              data-testid="detect-pick-colour"
              aria-pressed={tool === 'eyedropper'}
              disabled={!rasterReady}
              onClick={() => store.getState().setTool(tool === 'eyedropper' ? 'select' : 'eyedropper')}
            >
              {tool === 'eyedropper' ? 'Done picking' : 'Pick wall colour'}
            </Button>
          </div>
          {params.colorSamples.length > 0 && (
            <div className={styles.samples} data-testid="detect-samples">
              {params.colorSamples.map((c, i) => (
                <span className={styles.sample} key={c.join('-')} data-testid="detect-sample">
                  <span className={styles.swatch} style={{ background: rgbCss(c) }} />
                  {`#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`}
                  <button
                    type="button"
                    aria-label={`Remove colour ${i + 1}`}
                    onClick={() => set({ colorSamples: params.colorSamples.filter((_, j) => j !== i) })}
                  >
                    <X size={12} aria-hidden="true" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>

        <details className={styles.advanced} data-testid="detect-advanced">
          <summary>Advanced</summary>
          <div className={styles.fields}>
            <label htmlFor="detect-sensitivity">Sensitivity</label>
            <div>
              <input
                id="detect-sensitivity"
                data-testid="detect-sensitivity"
                type="range"
                min={-2}
                max={2}
                step={1}
                value={params.sensitivity}
                onChange={(e) => set({ sensitivity: Number(e.target.value) as DetectionParams['sensitivity'] })}
              />
              <div className={styles.muted}>{SENSITIVITY_LABEL[params.sensitivity]}</div>
            </div>
            <label htmlFor="detect-min">Thinnest wall</label>
            <input
              id="detect-min"
              data-testid="detect-min-thickness"
              type="number"
              min={2}
              step={1}
              value={params.minThicknessCm}
              onChange={(e) => set({ minThicknessCm: Number(e.target.value) })}
            />
            <label htmlFor="detect-max">Thickest wall</label>
            <input
              id="detect-max"
              data-testid="detect-max-thickness"
              type="number"
              min={3}
              step={1}
              value={params.maxThicknessCm}
              onChange={(e) => set({ maxThicknessCm: Number(e.target.value) })}
            />
            <label htmlFor="detect-style">Wall style</label>
            <select
              id="detect-style"
              data-testid="detect-style"
              value={params.style}
              onChange={(e) => set({ style: e.target.value as DetectionParams['style'] })}
            >
              <option value="auto">Auto</option>
              <option value="filled">Filled (solid or finely hatched)</option>
              <option value="outlined">Outlined (double lines)</option>
            </select>
          </div>
          {problem && <p className={styles.error}>{problem}</p>}
        </details>
      </fieldset>

      {running ? (
        <div className={styles.progress} data-testid="detect-progress">
          <div
            className={styles.bar}
            role="progressbar"
            aria-label="Detection progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
          >
            <div className={styles.barFill} style={{ width: `${percent}%` }} />
          </div>
          <div className={styles.progressText}>
            <span data-testid="detect-activity">
              {progress && progress.fraction > 0 ? activityAfter(progress.stage) : FIRST_ACTIVITY}…
            </span>
            <span>{percent}%</span>
          </div>
          <div className={styles.footer}>
            <Button data-testid="detect-cancel" onClick={() => cancelDetection(store)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div className={styles.footer}>
          <Button variant="ghost" onClick={() => store.getState().setDetectionUi({ dialogOpen: false })}>
            Close
          </Button>
          <Button
            variant="primary"
            data-testid="detect-run"
            disabled={problem !== null}
            onClick={() => startDetection(store)}
          >
            Run detection
          </Button>
        </div>
      )}
    </section>,
    dock,
  );
}
