import type { PlanFileDto } from '@hvm/shared';
import { type ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import { uploadPlan } from '../api/endpoints';
import { setPlanFileDropHandler } from '../plan2d/planFileDrop';
import { type AppStoreApi, useAppStoreApi } from '../store/store';
import { Button } from '../ui/Button';
import { ConfirmDialog, Dialog } from '../ui/Dialog';
import { CircleAlert, LoaderCircle } from '../ui/icons';
import styles from './ImportPlanFlow.module.css';
import {
  buildUploadForm,
  commitPlan,
  describeImportFailure,
  ImportError,
  importNotices,
  inspectPlanFile,
  PLAN_FILE_ACCEPT,
  type PlanInspection,
  type PrepareDeps,
  preparePlan,
  registerPlanPicker,
  SUPPORTED_FORMATS_TEXT,
} from './planImport';
import { prepareImageInWorker } from './prepareClient';
import { takePendingImport } from './startImportFromHome';

const DEPS: PrepareDeps = {
  prepareImage: prepareImageInWorker,
  rasterizePdf: async (file) => (await import('./pdf')).rasterizePdfFirstPage(file),
};

type Stage = 'checking' | 'preparing' | 'uploading';
type Flow =
  | { phase: 'idle' }
  | { phase: 'confirm-replace'; file: File; inspection: PlanInspection }
  | { phase: 'working'; fileName: string; stage: Stage; isPdf: boolean; preview: ImageBitmap | null }
  | { phase: 'error'; fileName: string; message: string };

const STAGE_TEXT: Record<Stage, (isPdf: boolean) => string> = {
  checking: () => 'Checking the file…',
  preparing: (isPdf) => (isPdf ? 'Reading page 1 of the PDF…' : 'Preparing the image…'),
  uploading: () => 'Saving the plan in this project…',
};
const STAGE_ORDER: Stage[] = ['checking', 'preparing', 'uploading'];

function Preview({ bitmap }: { bitmap: ImageBitmap }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    ctx.drawImage(bitmap, 0, 0);
  }, [bitmap]);
  return (
    <canvas
      ref={ref}
      className={styles.preview}
      role="img"
      aria-label="Preview of your plan"
      data-testid="import-preview"
    />
  );
}

/**
 * Plan import in the workspace (R-06-R-08): the Browse button and "Import plan", files dropped on the canvas, and the
 * file Home handed over after creating the project. One modal card shows what is happening; problems stay inline in it
 * and nothing is stored unless the whole import succeeds. While the scale is not set, importing again replaces the
 * plan after one confirmation (a wrong upload must not force deleting the project).
 */
export function ImportPlanFlow() {
  const store = useAppStoreApi();
  const [flow, setFlow] = useState<Flow>({ phase: 'idle' });
  const inputRef = useRef<HTMLInputElement>(null);
  const busy = useRef(false);
  const mounted = useRef(true);
  const ctl = useMemo<Control>(
    () => ({
      busy,
      set: (next) => {
        if (mounted.current) setFlow(next);
      },
    }),
    [],
  );

  useEffect(() => {
    mounted.current = true;
    const runFile = (file: File) => void startImport(ctl, store, file);
    const offDrop = setPlanFileDropHandler(runFile);
    const offPicker = registerPlanPicker(() => inputRef.current?.click());
    const handedOver = takePendingImport(store.getState().projectId);
    if (handedOver) runFile(handedOver);
    return () => {
      mounted.current = false;
      offDrop();
      offPicker();
    };
  }, [store, ctl]);

  const onPicked = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // picking the same file again must fire `change` again
    if (file) void startImport(ctl, store, file);
  };

  const close = () => setFlow({ phase: 'idle' });

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        hidden
        accept={PLAN_FILE_ACCEPT}
        data-testid="plan-file-input"
        aria-label="Choose a floor plan file"
        onChange={onPicked}
      />
      <ConfirmDialog
        open={flow.phase === 'confirm-replace'}
        title="Replace the plan?"
        message={
          flow.phase === 'confirm-replace' ? (
            <>
              This project already has a plan. "{flow.file.name}" will replace it. The scale isn't set yet, so nothing
              you have done depends on the old plan.
            </>
          ) : null
        }
        confirmLabel="Replace plan"
        onClose={close}
        onConfirm={() => {
          if (flow.phase !== 'confirm-replace') return;
          const { file, inspection } = flow;
          setFlow({
            phase: 'working',
            fileName: file.name,
            stage: 'preparing',
            isPdf: inspection.kind === 'pdf',
            preview: null,
          });
          void importFile(ctl, store, file, inspection);
        }}
        testId="import-replace"
      />
      <Dialog
        open={flow.phase === 'working'}
        onClose={close}
        dismissible={false}
        title="Importing your plan"
        size="sm"
        testId="import-progress"
      >
        {flow.phase === 'working' && (
          <>
            {flow.preview && <Preview bitmap={flow.preview} />}
            <p className={styles.fileName}>{flow.fileName}</p>
            <ol className={styles.steps} aria-live="polite">
              {STAGE_ORDER.map((stage) => {
                const at = STAGE_ORDER.indexOf(flow.stage);
                const index = STAGE_ORDER.indexOf(stage);
                return (
                  <li key={stage} className={index < at ? styles.done : index === at ? styles.active : styles.todo}>
                    {index === at ? <LoaderCircle size={14} className={styles.spinner} aria-hidden="true" /> : null}
                    {STAGE_TEXT[stage](flow.isPdf)}
                  </li>
                );
              })}
            </ol>
          </>
        )}
      </Dialog>
      <Dialog
        open={flow.phase === 'error'}
        onClose={close}
        title="This file can't be used as a plan"
        size="sm"
        testId="import-error"
        footer={
          <>
            <Button variant="ghost" onClick={close}>
              Close
            </Button>
            <Button
              variant="primary"
              data-autofocus=""
              onClick={() => {
                close();
                inputRef.current?.click();
              }}
            >
              Choose another file
            </Button>
          </>
        }
      >
        {flow.phase === 'error' && (
          <>
            <p className={styles.errorMessage} role="alert" data-testid="import-error-message">
              <CircleAlert size={18} aria-hidden="true" className={styles.errorIcon} />
              <span>{flow.message}</span>
            </p>
            <p className={styles.hint}>
              Use a {SUPPORTED_FORMATS_TEXT} file of up to 100 MB. Nothing was added to your project.
            </p>
          </>
        )}
      </Dialog>
    </>
  );
}

/** What the flow's functions need from the component. */
interface Control {
  busy: { current: boolean };
  set(flow: Flow): void;
}

async function startImport(ctl: Control, target: AppStoreApi, file: File): Promise<void> {
  if (ctl.busy.current) return;
  const s = target.getState();
  if (s.plan && s.doc.calibration) {
    s.pushToast({
      kind: 'info',
      text: "The scale of this project is already set, so its plan can't be replaced. Start a new project to use another plan.",
    });
    return;
  }
  ctl.busy.current = true;
  ctl.set({ phase: 'working', fileName: file.name, stage: 'checking', isPdf: false, preview: null });
  try {
    const inspection = await inspectPlanFile(file);
    if (target.getState().plan) {
      ctl.busy.current = false;
      ctl.set({ phase: 'confirm-replace', file, inspection });
      return;
    }
    await importFile(ctl, target, file, inspection);
  } catch (e) {
    fail(ctl, file, e);
  }
}

async function importFile(ctl: Control, target: AppStoreApi, file: File, inspection: PlanInspection): Promise<void> {
  ctl.busy.current = true;
  const isPdf = inspection.kind === 'pdf';
  let preview: ImageBitmap | null = null;
  try {
    ctl.set({ phase: 'working', fileName: file.name, stage: 'preparing', isPdf, preview: null });
    const prepared = await preparePlan(file, inspection, DEPS);
    preview = prepared.preview;
    ctl.set({ phase: 'working', fileName: file.name, stage: 'uploading', isPdf, preview });
    const dto = await uploadPlan(target.getState().projectId, buildUploadForm(prepared));
    const replaced = target.getState().plan !== null;
    commitPlan(target, dto);
    announce(target, dto, replaced);
    ctl.busy.current = false;
    ctl.set({ phase: 'idle' });
  } catch (e) {
    fail(ctl, file, e);
  } finally {
    preview?.close();
  }
}

function fail(ctl: Control, file: File, e: unknown): void {
  ctl.busy.current = false;
  if (!(e instanceof ImportError)) console.error('plan import failed', e);
  ctl.set({ phase: 'error', fileName: file.name, message: describeImportFailure(e) });
}

/**
 * Says what the user should know about the imported plan (page count, downscaling, low resolution); an ordinary import
 * needs no toast, the plan appearing is the answer. Replacing a plan is always confirmed.
 */
function announce(store: AppStoreApi, plan: PlanFileDto, replaced: boolean): void {
  const notices = importNotices(plan);
  if (notices.length === 0 && !replaced) return;
  store.getState().pushToast({
    kind: notices.some((n) => n.warning) ? 'warning' : 'info',
    text: [replaced ? 'Plan replaced.' : 'Plan imported.', ...notices.map((n) => n.text)].join(' '),
    ttlMs: 10_000,
  });
}
