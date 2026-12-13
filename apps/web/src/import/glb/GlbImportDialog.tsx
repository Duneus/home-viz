import {
  type DimsCm,
  ITEM_DEPTH_RANGE,
  ITEM_HEIGHT_RANGE,
  ITEM_NAME_LENGTH_RANGE,
  ITEM_WIDTH_RANGE,
  lockedResize,
  ORIENTATIONS,
  prefillDims,
  type Quat,
  rotateOrientation,
} from '@hvm/domain';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { isApiError } from '../../api/client';
import { specOf } from '../../editor/actions/itemSpecs';
import { placeSpec } from '../../editor/actions/placeItem';
import { showItemsTab } from '../../panels/items/itemsPanelStore';
import { libraryStore } from '../../panels/library/libraryStore';
import { dropRefusal } from '../../plan2d/dropItem';
import { useAppStoreApi } from '../../store/store';
import { Button } from '../../ui/Button';
import { ColorField } from '../../ui/ColorField';
import { Dialog } from '../../ui/Dialog';
import { LengthField } from '../../ui/LengthField';
import { showToast } from '../../ui/Toast';
import { GlbLoadError, orientedBox } from '../../view3d/models/normalize';
import { type AnalyzedModel, analyzeModelFile, defaultModelName } from './analyze';
import styles from './GlbImportDialog.module.css';
import { type CaptureThumb, GlbPreview } from './GlbPreview';
import { glbImportStore } from './openGlbImport';
import { submitModel } from './submit';

const DEFAULT_COLOR = '#b9b2a6';
const IDENTITY = ORIENTATIONS[0] as Quat;

type Phase =
  | { kind: 'pick'; error: string | null }
  | { kind: 'reading'; fileName: string }
  | { kind: 'ready'; file: File; model: AnalyzedModel };

/** The dialog the library's "Upload GLB" button opens (R-35, R-36). Mounted once by the library panel, inside the workspace tree. */
export function GlbImportHost() {
  const open = useStore(glbImportStore, (s) => s.open);
  const close = () => glbImportStore.setState({ open: false });
  return <ImportDialog open={open} onClose={close} />;
}

function ImportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [phase, setPhase] = useState<Phase>({ kind: 'pick', error: null });
  const [busy, setBusy] = useState(false);
  const close = () => {
    onClose();
    setPhase({ kind: 'pick', error: null });
  };
  return (
    <Dialog
      open={open}
      onClose={close}
      title="Import a 3D model"
      size="lg"
      dismissible={!busy}
      testId="glb-import-dialog"
      description={
        phase.kind === 'ready'
          ? 'Check that the model stands upright and faces the FRONT arrow, then give it its real size.'
          : 'Choose a .glb file, or a self-contained .gltf, up to 50 MB.'
      }
    >
      {phase.kind === 'ready' ? (
        <ImportForm
          file={phase.file}
          model={phase.model}
          busy={busy}
          setBusy={setBusy}
          onBack={() => setPhase({ kind: 'pick', error: null })}
          onDone={close}
        />
      ) : (
        <Picker phase={phase} setPhase={setPhase} onCancel={close} />
      )}
    </Dialog>
  );
}

function Picker({
  phase,
  setPhase,
  onCancel,
}: {
  phase: Exclude<Phase, { kind: 'ready' }>;
  setPhase: (p: Phase) => void;
  onCancel: () => void;
}) {
  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setPhase({ kind: 'reading', fileName: file.name });
    try {
      setPhase({ kind: 'ready', file, model: await analyzeModelFile(file) });
    } catch (e) {
      const message =
        e instanceof GlbLoadError ? e.message : `Couldn't read this 3D file (${e instanceof Error ? e.message : e}).`;
      setPhase({ kind: 'pick', error: message });
    }
  };
  const reading = phase.kind === 'reading';
  const errorRef = useRef<HTMLParagraphElement>(null);
  const failed = phase.kind === 'pick' && phase.error !== null;
  // The disabled file input dropped focus to <body> while reading; bring it back into the dialog on failure.
  useEffect(() => {
    if (failed) errorRef.current?.focus();
  }, [failed]);
  return (
    <>
      <div className={styles.pick}>
        <p>{reading ? `Reading ${phase.fileName}…` : 'Pick a model file from your computer.'}</p>
        <input
          className={styles.fileInput}
          type="file"
          accept=".glb,.gltf,model/gltf-binary,model/gltf+json"
          disabled={reading}
          data-autofocus=""
          data-testid="glb-file-input"
          aria-label="3D model file"
          onChange={(e) => {
            const input = e.currentTarget;
            void onFile(input.files?.[0]);
            input.value = ''; // the same file can be chosen again after a failure
          }}
        />
      </div>
      {phase.kind === 'pick' && phase.error && (
        <p ref={errorRef} tabIndex={-1} className={styles.error} role="alert" data-testid="glb-error">
          {phase.error} Nothing was saved.
        </p>
      )}
      <div className={styles.footer}>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </>
  );
}

const ROTATIONS: { axis: 'x' | 'y' | 'z'; dir: 1 | -1; label: string }[] = [
  { axis: 'x', dir: -1, label: 'X −90°' },
  { axis: 'y', dir: -1, label: 'Y −90°' },
  { axis: 'z', dir: -1, label: 'Z −90°' },
  { axis: 'x', dir: 1, label: 'X +90°' },
  { axis: 'y', dir: 1, label: 'Y +90°' },
  { axis: 'z', dir: 1, label: 'Z +90°' },
];

const fmt = (m: number) => (Math.round(m * 1000) / 1000).toString();

function ImportForm({
  file,
  model,
  busy,
  setBusy,
  onBack,
  onDone,
}: {
  file: File;
  model: AnalyzedModel;
  busy: boolean;
  setBusy: (b: boolean) => void;
  onBack: () => void;
  onDone: () => void;
}) {
  const [orientation, setOrientation] = useState<Quat>(IDENTITY);
  const box = useMemo(() => orientedBox(model.root, orientation), [model.root, orientation]);
  const native = useMemo(() => prefillDims(box), [box]);
  const [dims, setDims] = useState<DimsCm>(() => stripFlag(native));
  const [lock, setLock] = useState(true);
  const [name, setName] = useState(() => defaultModelName(file.name, ITEM_NAME_LENGTH_RANGE[1]));
  const [color, setColor] = useState(DEFAULT_COLOR);
  const store = useAppStoreApi();
  const refusal = dropRefusal(store);
  const [place, setPlace] = useState(refusal === null);
  const [error, setError] = useState<string | null>(null);
  const capture = useRef<CaptureThumb | null>(null);
  const onCapture = useCallback((fn: CaptureThumb) => {
    capture.current = fn;
  }, []);

  const trimmed = name.trim();
  const nameOk = trimmed.length >= ITEM_NAME_LENGTH_RANGE[0] && trimmed.length <= ITEM_NAME_LENGTH_RANGE[1];

  const rotate = (axis: 'x' | 'y' | 'z', dir: 1 | -1) => {
    const next = rotateOrientation(orientation, axis, dir);
    setOrientation(next);
    setDims(stripFlag(prefillDims(orientedBox(model.root, next)))); // re-prefilled on every change (R-35)
  };
  const reset = () => {
    setOrientation(IDENTITY);
    setDims(stripFlag(prefillDims(orientedBox(model.root, IDENTITY))));
  };
  const resize = (axis: 'w' | 'd' | 'h', value: number) => {
    if (lock) {
      const next = lockedResize({ w: dims.widthCm, d: dims.depthCm, h: dims.heightCm }, axis, value);
      setDims({ widthCm: next.w, depthCm: next.d, heightCm: next.h });
      return;
    }
    setDims((d) => ({
      ...d,
      ...(axis === 'w' ? { widthCm: value } : axis === 'd' ? { depthCm: value } : { heightCm: value }),
    }));
  };

  const submit = async () => {
    if (!nameOk || busy) return;
    setBusy(true);
    setError(null);
    try {
      const thumb = await (capture.current?.() ?? Promise.resolve(null)).catch(() => null);
      const { asset, libraryItem } = await submitModel({
        file,
        name: trimmed,
        color,
        dims,
        orientation,
        orientedBoxM: box,
        triangleCount: model.triangleCount,
        thumb,
      });
      libraryStore.setState((s) => ({
        items: [...s.items.filter((i) => i.id !== libraryItem.id), libraryItem],
        status: 'ready',
      }));
      store.getState().addModelAssets([asset]);
      showItemsTab('library');
      let placed = false;
      if (place && dropRefusal(store) === null) {
        placed = placeSpec(store, specOf(libraryItem), { libraryItemId: libraryItem.id }) !== null;
      }
      showToast({
        message: placed
          ? `Imported "${libraryItem.name}" and placed it.`
          : `Imported "${libraryItem.name}". Find it in the Library tab.`,
        kind: 'success',
      });
      onDone();
    } catch (e) {
      setError(`Could not save the model. ${isApiError(e) ? e.message : e instanceof Error ? e.message : ''}`.trim());
    } finally {
      setBusy(false);
    }
  };

  const [sx = 0, sy = 0, sz = 0] = box.max.map((v, i) => v - (box.min[i] ?? 0));
  const warnings = [
    ...(native.implausible ? ['Native size looks like mm or cm. Enter the real size below.'] : []),
    ...model.warnings,
  ];

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className={styles.layout}>
        <div className={styles.preview}>
          <GlbPreview
            root={model.root}
            orientation={orientation}
            dims={dims}
            frameKey={orientation.join(',')}
            onCapture={onCapture}
          />
        </div>
        <div className={styles.controls}>
          <div className={styles.row}>
            <span className={styles.label}>Orientation</span>
            <fieldset className={styles.rotations} aria-label="Rotate the model">
              {ROTATIONS.map((r) => (
                <Button
                  key={`${r.axis}${r.dir}`}
                  size="sm"
                  disabled={busy}
                  onClick={() => rotate(r.axis, r.dir)}
                  data-testid={`glb-rot-${r.axis}${r.dir === 1 ? '+' : '-'}`}
                >
                  {r.label}
                </Button>
              ))}
            </fieldset>
            <Button size="sm" variant="ghost" disabled={busy} onClick={reset} data-testid="glb-rot-reset">
              Reset orientation
            </Button>
          </div>
          <p className={styles.facts} data-testid="glb-facts">
            In the file: {fmt(sx)} × {fmt(sz)} × {fmt(sy)} m (W × D × H)
            <br />
            {model.triangleCount.toLocaleString('en')} triangles
          </p>
          {warnings.map((w) => (
            <p key={w} className={styles.warning} role="status" data-testid="glb-warning">
              {w}
            </p>
          ))}
          <label className={styles.row}>
            <span className={styles.label}>Name</span>
            <input
              className={`${styles.text} ${nameOk ? '' : styles.invalid}`}
              value={name}
              maxLength={ITEM_NAME_LENGTH_RANGE[1]}
              onChange={(e) => setName(e.target.value)}
              aria-invalid={nameOk ? undefined : true}
              data-testid="glb-name"
            />
          </label>
          <div className={styles.sizes}>
            <span className={styles.label}>Width</span>
            <span className={styles.label}>Depth</span>
            <span className={styles.label}>Height</span>
            <LengthField
              label="Width"
              value={dims.widthCm}
              min={ITEM_WIDTH_RANGE[0]}
              max={ITEM_WIDTH_RANGE[1]}
              disabled={busy}
              onCommit={(v) => resize('w', v)}
              testId="glb-width"
            />
            <LengthField
              label="Depth"
              value={dims.depthCm}
              min={ITEM_DEPTH_RANGE[0]}
              max={ITEM_DEPTH_RANGE[1]}
              disabled={busy}
              onCommit={(v) => resize('d', v)}
              testId="glb-depth"
            />
            <LengthField
              label="Height"
              value={dims.heightCm}
              min={ITEM_HEIGHT_RANGE[0]}
              max={ITEM_HEIGHT_RANGE[1]}
              disabled={busy}
              onCommit={(v) => resize('h', v)}
              testId="glb-height"
            />
          </div>
          <label className={styles.check}>
            <input type="checkbox" checked={lock} onChange={(e) => setLock(e.target.checked)} data-testid="glb-lock" />
            Lock proportions
          </label>
          <div className={styles.row}>
            <span className={styles.label}>Colour</span>
            <ColorField value={color} onChange={setColor} label="Placeholder colour" />
          </div>
          <label className={styles.check} title={refusal ?? undefined}>
            <input
              type="checkbox"
              checked={place && refusal === null}
              disabled={refusal !== null || busy}
              onChange={(e) => setPlace(e.target.checked)}
              data-testid="glb-place"
            />
            Place it in the layout now
          </label>
        </div>
      </div>
      {error && (
        <p className={styles.error} role="alert" data-testid="glb-error">
          {error}
        </p>
      )}
      <div className={styles.footer}>
        <Button variant="ghost" onClick={onBack} disabled={busy}>
          Choose another file
        </Button>
        <Button variant="primary" type="submit" busy={busy} disabled={!nameOk} data-testid="glb-import">
          Import
        </Button>
      </div>
    </form>
  );
}

function stripFlag({ widthCm, depthCm, heightCm }: DimsCm & { implausible?: boolean }): DimsCm {
  return { widthCm, depthCm, heightCm };
}
