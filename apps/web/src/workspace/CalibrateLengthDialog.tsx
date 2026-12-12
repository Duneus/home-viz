import { type Calibration, calibrationWarnings, cmPerPx, parseLengthCm } from '@hvm/domain';
import { useState } from 'react';
import { useStore } from 'zustand';
import { resetCalibrateTool } from '../editor/tools/calibrate';
import { calibrationUi, type LengthPrompt, submitLength, tracedContent } from '../editor/tools/calibrateFlow';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { CircleAlert } from '../ui/icons';
import styles from './CalibrateDialogs.module.css';

export const SHORT_LINE_TEXT =
  'Short reference line: accuracy will suffer. Zoom in and use a longer length if you can.';

const formatMetres = (cm: number): string => `${(cm / 100).toFixed(cm >= 10_000 ? 0 : 1)} m`;

/** The length prompt's content for a given `text`: the scale it would make and the R-12 warnings. */
export function lengthPreview(prompt: LengthPrompt, text: string) {
  const lengthCm = parseLengthCm(text);
  const px = Math.hypot(prompt.p2.x - prompt.p1.x, prompt.p2.y - prompt.p1.y);
  if (lengthCm === null || !(lengthCm > 0)) return { lengthCm: null, px, summary: null, warnings: [] as string[] };
  const cal: Calibration = { p1: prompt.p1, p2: prompt.p2, lengthCm };
  const scale = cmPerPx(cal);
  const plan = prompt.store.getState().plan;
  const warnings: string[] = [];
  let summary = `1 px = ${Number(scale.toFixed(2))} cm`;
  if (plan) {
    const widest = Math.max(plan.widthPx, plan.heightPx) * scale;
    summary += `, so the plan is about ${formatMetres(widest)} on its longest side.`;
    const found = calibrationWarnings(cal, plan);
    if (found.includes('short-line')) warnings.push(SHORT_LINE_TEXT);
    if (found.includes('unusual-scale'))
      warnings.push(`Unusual scale: ${formatMetres(widest)} is not a typical home plan. Check the value.`);
  }
  return { lengthCm, px, summary, warnings };
}

function LengthForm({ prompt }: { prompt: LengthPrompt }) {
  const [text, setText] = useState('');
  const preview = lengthPreview(prompt, text);
  const invalid = text.trim() !== '' && preview.lengthCm === null;
  const recalibrating = prompt.store.getState().doc.calibration !== null;
  const content = tracedContent(prompt.store.getState().doc);
  const unusual = preview.warnings.some((w) => w.startsWith('Unusual'));
  const cancel = () => resetCalibrateTool(prompt.store);

  const submit = () => {
    if (preview.lengthCm !== null) submitLength(prompt, preview.lengthCm);
  };

  return (
    <Dialog
      open
      onClose={cancel}
      title={recalibrating ? 'Recalibrate: how long is this line?' : 'How long is this line?'}
      size="sm"
      testId="calibrate-dialog"
      footer={
        <>
          <Button variant="ghost" onClick={cancel} data-testid="calibrate-cancel">
            {unusual ? 'Measure again' : 'Cancel'}
          </Button>
          <Button
            variant="primary"
            disabled={preview.lengthCm === null}
            onClick={submit}
            data-testid="calibrate-submit"
          >
            {unusual
              ? 'Keep this scale'
              : recalibrating && content.walls + content.openings + content.items > 0
                ? 'Continue'
                : 'Set scale'}
          </Button>
        </>
      }
    >
      <form
        className={styles.form}
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <p className={styles.lead}>
          The line you marked is <strong>{Number(preview.px.toFixed(1))} px</strong> long on the plan. Enter how long it
          is in real life.
        </p>
        <label className={styles.field}>
          <span className={styles.label}>Real length</span>
          <span className={`${styles.input} ${invalid ? styles.invalid : ''}`}>
            <input
              type="text"
              inputMode="decimal"
              autoComplete="off"
              spellCheck={false}
              placeholder="e.g. 500 or 5 m"
              value={text}
              data-autofocus=""
              data-testid="calibrate-length"
              aria-invalid={invalid || undefined}
              onChange={(e) => setText(e.target.value)}
            />
            <span className={styles.unit} aria-hidden="true">
              cm
            </span>
          </span>
        </label>
        {invalid ? (
          <p className={styles.error} role="alert">
            Enter a length like 500, 500cm or 5m.
          </p>
        ) : (
          <p className={styles.help} data-testid="calibrate-summary">
            {preview.summary ?? 'Type centimetres (500) or metres (5m). A wall or a printed dimension works well.'}
          </p>
        )}
        {preview.warnings.map((w) => (
          <p key={w} className={styles.warning} role="status" data-testid="calibrate-warning">
            <CircleAlert size={16} aria-hidden="true" />
            <span>{w}</span>
          </p>
        ))}
      </form>
    </Dialog>
  );
}

/** R-11: after the second click, asks for the real length of the line. */
export function CalibrateLengthDialog() {
  const prompt = useStore(calibrationUi, (s) => s.length);
  return prompt ? (
    <LengthForm key={`${prompt.p1.x},${prompt.p1.y},${prompt.p2.x},${prompt.p2.y}`} prompt={prompt} />
  ) : null;
}
