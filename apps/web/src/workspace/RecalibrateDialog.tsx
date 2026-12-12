import { calibrationWarnings, cmPerPx } from '@hvm/domain';
import { useMemo } from 'react';
import { useStore } from 'zustand';
import { resetCalibrateTool } from '../editor/tools/calibrate';
import {
  applyCalibration,
  calibrationUi,
  changeSentence,
  consequencesOf,
  type Preview,
  previewRecalibration,
  type RecalibrationPrompt,
  tracedContent,
} from '../editor/tools/calibrateFlow';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { CircleAlert } from '../ui/icons';
import styles from './CalibrateDialogs.module.css';
import { CalibrateLengthDialog, SHORT_LINE_TEXT } from './CalibrateLengthDialog';

/** R-13: a change of more than this recommends reviewing the walls. */
const BIG_CHANGE = 0.1;

const count = (n: number, one: string, many: string): string | null =>
  n === 0 ? null : `${n} ${n === 1 ? one : many}`;

function joinList(parts: (string | null)[]): string {
  const list = parts.filter((p): p is string => p !== null);
  if (list.length <= 1) return list[0] ?? '';
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
}

function ConfirmContent({ prompt, preview }: { prompt: RecalibrationPrompt; preview: Preview }) {
  const { store, cal } = prompt;
  const doc = store.getState().doc;
  const content = tracedContent(doc);
  const before = doc.calibration ? cmPerPx(doc.calibration) : null;
  const after = cmPerPx(cal);
  const k = before ? after / before : 1;
  const plan = store.getState().plan;
  const warnings = plan ? calibrationWarnings(cal, plan) : [];
  const traced = joinList([
    count(content.walls, 'wall', 'walls'),
    count(content.openings, 'opening', 'openings'),
    count(content.items, 'item position', 'item positions'),
  ]);

  return (
    <div className={styles.form}>
      <p className={styles.headline} data-testid="recalibrate-percent">
        {changeSentence(k)}
      </p>
      <p className={styles.lead}>
        The scale goes from <strong>1 px = {before ? Number(before.toFixed(2)) : '?'} cm</strong> to{' '}
        <strong>1 px = {Number(after.toFixed(2))} cm</strong>.{' '}
        {traced ? `That rescales ${traced}, in every layout.` : ''} Heights and furniture sizes (W × D × H) stay as they
        are.
      </p>
      {preview.ok &&
        consequencesOf(preview.report, 'will').map((line) => (
          <p key={line} className={styles.warning} role="status">
            <CircleAlert size={16} aria-hidden="true" />
            <span>{line}</span>
          </p>
        ))}
      {Math.abs(k - 1) > BIG_CHANGE && (
        <p className={styles.warning} role="status" data-testid="recalibrate-big-change">
          <CircleAlert size={16} aria-hidden="true" />
          <span>
            This is a big change (more than 10 %). Review your walls afterwards; if they were detected automatically,
            it's often better to delete them and detect again.
          </span>
        </p>
      )}
      {warnings.includes('short-line') && (
        <p className={styles.warning} role="status">
          <CircleAlert size={16} aria-hidden="true" />
          <span>{SHORT_LINE_TEXT}</span>
        </p>
      )}
      {warnings.includes('unusual-scale') && (
        <p className={styles.warning} role="status">
          <CircleAlert size={16} aria-hidden="true" />
          <span>Unusual scale: the plan would not be a typical size for a home. Check the length you entered.</span>
        </p>
      )}
      {!preview.ok && (
        <p className={styles.error} role="alert" data-testid="recalibrate-error">
          {preview.message}
        </p>
      )}
      <p className={styles.help}>You can undo this change.</p>
    </div>
  );
}

function Confirm({ prompt }: { prompt: RecalibrationPrompt }) {
  const preview = useMemo(() => previewRecalibration(prompt.store.getState().doc, prompt.cal), [prompt]);
  const cancel = () => resetCalibrateTool(prompt.store);
  return (
    <Dialog
      open
      onClose={cancel}
      title="Change the scale?"
      size="md"
      testId="recalibrate-dialog"
      footer={
        <>
          <Button variant="ghost" onClick={cancel} data-testid="recalibrate-cancel">
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={!preview.ok}
            data-autofocus=""
            data-testid="recalibrate-confirm"
            onClick={() => applyCalibration(prompt.store, prompt.cal)}
          >
            Change scale
          </Button>
        </>
      }
    >
      <ConfirmContent prompt={prompt} preview={preview} />
    </Dialog>
  );
}

/**
 * The dialogs of the Calibrate tool (R-11, R-13): the real length of the reference line, and, when a recalibration
 * would change what was traced, the size of the change in percent and what it does to walls and openings.
 */
export function RecalibrateDialog() {
  const confirm = useStore(calibrationUi, (s) => s.confirm);
  return (
    <>
      <CalibrateLengthDialog />
      {confirm && <Confirm prompt={confirm} />}
    </>
  );
}
