import {
  type Id,
  ITEM_DEPTH_RANGE,
  ITEM_ELEVATION_RANGE,
  ITEM_HEIGHT_RANGE,
  ITEM_NAME_LENGTH_RANGE,
  ITEM_WIDTH_RANGE,
  lockedResize,
  type Placement,
  type PlacementPatch,
  updatePlacements,
} from '@hvm/domain';
import { type KeyboardEvent, type ReactNode, useEffect, useState } from 'react';
import { specOf } from '../../editor/actions/itemSpecs';
import { runAction } from '../../editor/actions/run';
import type { ActionId } from '../../editor/actions/types';
import { reportActionError } from '../../store/errors';
import { selectRenderDoc } from '../../store/selectors';
import { useAppStore, useAppStoreApi } from '../../store/store';
import { Button } from '../../ui/Button';
import { ColorField } from '../../ui/ColorField';
import { BookmarkPlus, Copy, Link2, Link2Off, Lock, LockOpen, RotateCcw, RotateCw, Trash2 } from '../../ui/icons';
import { LengthField } from '../../ui/LengthField';
import { NumberField } from '../../ui/NumberField';
import { Tooltip } from '../../ui/Tooltip';
import { BoundsBadge } from '../../view3d/models/BoundsBadge';
import { showItemsTab } from '../items/itemsPanelStore';
import { saveToLibrary } from '../library/libraryStore';
import styles from './PlacementInspector.module.css';

const NO_IDS: readonly Id[] = [];
const round2 = (v: number): number => Math.round(v * 100) / 100;

const KIND_LABEL = { catalog: 'Catalog item', box: 'Custom box', model: '3D model' } as const;

/**
 * Item properties (R-32) for the selected placement(s): name, W x D x H with lock proportions, colour, elevation, lock,
 * position and angle (R-29, R-45), collision flag, notes, Save to library. A multi-selection shows the shared actions.
 * Edits are single history steps; typing bursts in one field merge (R-05d).
 */
export function PlacementInspector() {
  const ids = useAppStore((s) => (s.selection.kind === 'items' ? s.selection.placementIds : NO_IDS));
  const placements = useAppStore((s) => selectRenderDoc(s).placements);
  const selected = ids.map((id) => placements[id]).filter((p): p is Placement => p !== undefined);
  if (selected.length === 0) return null;
  const [only] = selected;
  return selected.length === 1 && only ? <SingleInspector p={only} /> : <GroupInspector items={selected} />;
}

/** Applies a patch to placements as one history step; a refused value becomes a toast. */
function useEdit() {
  const store = useAppStoreApi();
  return (label: string, patches: Record<Id, PlacementPatch>, mergeKey?: string) => {
    try {
      store.getState().execute(label, (d) => updatePlacements(d, patches), mergeKey ? { mergeKey } : undefined);
    } catch (e) {
      reportActionError(store, e);
    }
  };
}

function SingleInspector({ p }: { p: Placement }) {
  const edit = useEdit();
  const [saving, setSaving] = useState(false);
  const patch = (label: string, field: string, change: PlacementPatch) =>
    edit(label, { [p.id]: change }, `edit:${p.id}:${field}`);

  const resize = (axis: 'w' | 'd' | 'h', value: number) => {
    const base = { w: p.widthCm, d: p.depthCm, h: p.heightCm };
    const next = p.lockProportions ? lockedResize(base, axis, value) : { ...base, [axis]: value };
    patch('Resize', 'size', { widthCm: round2(next.w), depthCm: round2(next.d), heightCm: round2(next.h) });
  };

  const save = async () => {
    setSaving(true);
    await saveToLibrary(specOf(p), () => showItemsTab('library'));
    setSaving(false);
  };

  const moveHint = p.locked ? 'Unlock the item to move or rotate it' : undefined;

  return (
    <div className={styles.stack} data-testid="placement-inspector">
      <div className={styles.field}>
        <TextField
          label="Name"
          value={p.name}
          onCommit={(name) => patch('Rename', 'name', { name })}
          testId="placement-name"
        />
        <span className={styles.kind}>{KIND_LABEL[p.kind]}</span>
      </div>

      <fieldset className={styles.group}>
        <legend className={styles.legend}>
          Size (cm)
          <Tooltip text={p.lockProportions ? 'Proportions locked: sizes change together' : 'Lock proportions'}>
            <button
              type="button"
              className={`${styles.toggle} ${p.lockProportions ? styles.toggleOn : ''}`}
              aria-pressed={p.lockProportions}
              aria-label="Lock proportions"
              onClick={() => patch('Lock proportions', 'lockProportions', { lockProportions: !p.lockProportions })}
              data-testid="placement-lock-proportions"
            >
              {p.lockProportions ? <Link2 size={14} aria-hidden="true" /> : <Link2Off size={14} aria-hidden="true" />}
            </button>
          </Tooltip>
        </legend>
        <div className={styles.triple}>
          <Labelled text="Width">
            <LengthField
              label="Width"
              value={p.widthCm}
              min={ITEM_WIDTH_RANGE[0]}
              max={ITEM_WIDTH_RANGE[1]}
              decimals={2}
              onCommit={(v) => resize('w', v)}
              testId="placement-width"
            />
          </Labelled>
          <Labelled text="Depth">
            <LengthField
              label="Depth"
              value={p.depthCm}
              min={ITEM_DEPTH_RANGE[0]}
              max={ITEM_DEPTH_RANGE[1]}
              decimals={2}
              onCommit={(v) => resize('d', v)}
              testId="placement-depth"
            />
          </Labelled>
          <Labelled text="Height">
            <LengthField
              label="Height"
              value={p.heightCm}
              min={ITEM_HEIGHT_RANGE[0]}
              max={ITEM_HEIGHT_RANGE[1]}
              decimals={2}
              onCommit={(v) => resize('h', v)}
              testId="placement-height"
            />
          </Labelled>
        </div>
      </fieldset>

      <fieldset className={styles.group} disabled={p.locked} title={moveHint}>
        <legend className={styles.legend}>Position (cm) and angle</legend>
        <div className={styles.triple}>
          <Labelled text="X">
            <LengthField
              label="Position X"
              value={p.xCm}
              allowNegative
              decimals={1}
              onCommit={(xCm) => patch('Move', 'x', { xCm })}
              testId="placement-x"
            />
          </Labelled>
          <Labelled text="Y">
            <LengthField
              label="Position Y"
              value={p.yCm}
              allowNegative
              decimals={1}
              onCommit={(yCm) => patch('Move', 'y', { yCm })}
              testId="placement-y"
            />
          </Labelled>
          <Labelled text="Angle">
            <NumberField
              label="Rotation angle in degrees"
              value={p.rotationDeg}
              min={-360}
              max={360}
              decimals={1}
              unit="°"
              onCommit={(rotationDeg) => patch('Rotate', 'rotation', { rotationDeg })}
              testId="placement-rotation"
            />
          </Labelled>
        </div>
      </fieldset>

      <div className={styles.field}>
        <span className={styles.legend}>Elevation (cm)</span>
        <LengthField
          label="Elevation"
          value={p.elevationCm}
          min={ITEM_ELEVATION_RANGE[0]}
          max={ITEM_ELEVATION_RANGE[1]}
          decimals={1}
          onCommit={(elevationCm) => patch('Set elevation', 'elevation', { elevationCm })}
          testId="placement-elevation"
        />
      </div>

      <div className={styles.field}>
        <span className={styles.legend}>Colour</span>
        <ColorField
          value={p.color}
          onChange={(color) => patch('Change colour', 'color', { color })}
          label="Item colour"
          testId="placement-color"
        />
      </div>

      <label className={styles.check}>
        <input
          type="checkbox"
          checked={p.collides}
          onChange={(e) => patch('Toggle collisions', 'collides', { collides: e.target.checked })}
          data-testid="placement-collides"
        />
        Counts for collision warnings
      </label>

      <NotesField value={p.notes} onCommit={(notes) => patch('Edit notes', 'notes', { notes })} />

      {p.kind === 'model' && <BoundsBadge placementId={p.id} />}

      <ActionRow items={[p]} />
      <Button
        icon={<BookmarkPlus size={15} aria-hidden="true" />}
        onClick={() => void save()}
        busy={saving}
        data-testid="placement-save-library"
      >
        Save to library
      </Button>
    </div>
  );
}

function GroupInspector({ items }: { items: Placement[] }) {
  const edit = useEdit();
  const first = items[0];
  const sameColor = items.every((p) => p.color === first?.color);
  return (
    <div className={styles.stack} data-testid="placement-group-inspector">
      <p className={styles.summary}>{items.length} items selected. Drag any of them to move the group.</p>
      <div className={styles.field}>
        <span className={styles.legend}>Colour</span>
        <ColorField
          value={sameColor && first ? first.color : '#cccccc'}
          onChange={(color) =>
            edit('Change colour', Object.fromEntries(items.map((p) => [p.id, { color }])), `edit:group:color`)
          }
          label="Colour of all selected items"
        />
      </div>
      <ActionRow items={items} />
    </div>
  );
}

/** Rotate, duplicate, lock and delete: the same actions as the keyboard (R, Shift+R, Mod+D, L, Delete). */
function ActionRow({ items }: { items: Placement[] }) {
  const store = useAppStoreApi();
  const allLocked = items.every((p) => p.locked);
  const run = (id: ActionId) => runAction(store, id);
  return (
    <div className={styles.actions} role="toolbar" aria-label="Item actions">
      <Tooltip text="Rotate -90° (Shift+R)">
        <Button size="sm" aria-label="Rotate counter-clockwise" onClick={() => run('rotateCcw')}>
          <RotateCcw size={15} aria-hidden="true" />
        </Button>
      </Tooltip>
      <Tooltip text="Rotate +90° (R)">
        <Button size="sm" aria-label="Rotate clockwise" onClick={() => run('rotateCw')} data-testid="placement-rotate">
          <RotateCw size={15} aria-hidden="true" />
        </Button>
      </Tooltip>
      <Tooltip text="Duplicate (Ctrl/Cmd+D)">
        <Button size="sm" aria-label="Duplicate" onClick={() => run('duplicate')} data-testid="placement-duplicate">
          <Copy size={15} aria-hidden="true" />
        </Button>
      </Tooltip>
      <Tooltip text={allLocked ? 'Unlock (L)' : 'Lock: no moving or rotating (L)'}>
        <Button
          size="sm"
          aria-label={allLocked ? 'Unlock' : 'Lock'}
          aria-pressed={allLocked}
          onClick={() => run('toggleLock')}
          data-testid="placement-locked"
        >
          {allLocked ? <Lock size={15} aria-hidden="true" /> : <LockOpen size={15} aria-hidden="true" />}
        </Button>
      </Tooltip>
      <Tooltip text="Delete (Del)">
        <Button
          size="sm"
          variant="danger"
          aria-label="Delete"
          onClick={() => run('deleteSelection')}
          data-testid="placement-delete"
        >
          <Trash2 size={15} aria-hidden="true" />
        </Button>
      </Tooltip>
    </div>
  );
}

function Labelled({ text, children }: { text: string; children: ReactNode }) {
  return (
    <div className={styles.labelled}>
      <span className={styles.sub}>{text}</span>
      {children}
    </div>
  );
}

const validName = (text: string): boolean =>
  text.trim().length >= ITEM_NAME_LENGTH_RANGE[0] && text.trim().length <= ITEM_NAME_LENGTH_RANGE[1];

/** Name entry (R-29): valid text commits on Enter or blur, invalid text stays red and uncommitted, Esc reverts. */
function TextField({
  label,
  value,
  onCommit,
  testId,
}: {
  label: string;
  value: string;
  onCommit: (v: string) => void;
  testId?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new committed value discards the draft
  useEffect(() => setDraft(null), [value]);
  const shown = draft ?? value;
  const invalid = draft !== null && !validName(draft);
  const commit = () => {
    if (draft === null || invalid) return;
    setDraft(null);
    if (draft.trim() !== value) onCommit(draft.trim());
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commit();
    } else if (e.key === 'Escape') {
      if (draft !== null) {
        e.preventDefault();
        e.stopPropagation();
        setDraft(null);
      } else e.currentTarget.blur();
    }
  };
  return (
    <input
      className={`${styles.text} ${invalid ? styles.invalid : ''}`}
      value={shown}
      maxLength={ITEM_NAME_LENGTH_RANGE[1]}
      aria-label={label}
      aria-invalid={invalid || undefined}
      title={invalid ? `Enter a name of 1 to ${ITEM_NAME_LENGTH_RANGE[1]} characters` : undefined}
      onChange={(e) => setDraft(e.target.value)}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={commit}
      onKeyDown={onKeyDown}
      data-testid={testId}
    />
  );
}

function NotesField({ value, onCommit }: { value: string; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new committed value discards the draft
  useEffect(() => setDraft(null), [value]);
  return (
    <label className={styles.field}>
      <span className={styles.legend}>Notes</span>
      <textarea
        className={styles.notes}
        rows={2}
        value={draft ?? value}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft !== null && draft !== value) onCommit(draft);
          setDraft(null);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            setDraft(null);
            e.currentTarget.blur();
          }
        }}
        data-testid="placement-notes"
      />
    </label>
  );
}
