import {
  ITEM_DEPTH_RANGE,
  ITEM_ELEVATION_RANGE,
  ITEM_HEIGHT_RANGE,
  ITEM_NAME_LENGTH_RANGE,
  ITEM_WIDTH_RANGE,
} from '@hvm/domain';
import type { LibraryItemDto, LibraryItemPatch } from '@hvm/shared';
import { useState } from 'react';
import { Button } from '../../ui/Button';
import { ColorField } from '../../ui/ColorField';
import { LengthField } from '../../ui/LengthField';
import styles from '../items/CustomBoxDialog.module.css';

/** Editable fields of a library item (R-34): everything except what it is (kind, catalog type, model link). */
export function LibraryEditForm({
  item,
  onSave,
  onCancel,
}: {
  item: LibraryItemDto;
  onSave: (patch: LibraryItemPatch) => Promise<void>;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState({
    name: item.name,
    widthCm: item.widthCm,
    depthCm: item.depthCm,
    heightCm: item.heightCm,
    elevationCm: item.elevationCm,
    color: item.color,
    collides: item.collides,
  });
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof draft>(key: K, value: (typeof draft)[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));

  const name = draft.name.trim();
  const nameOk = name.length >= ITEM_NAME_LENGTH_RANGE[0] && name.length <= ITEM_NAME_LENGTH_RANGE[1];

  const save = async () => {
    if (!nameOk) return;
    setBusy(true);
    await onSave({ ...draft, name });
    setBusy(false);
  };

  return (
    <form
      className={styles.form}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <label className={styles.row}>
        <span className={styles.label}>Name</span>
        <input
          className={`${styles.text} ${nameOk ? '' : styles.invalid}`}
          value={draft.name}
          maxLength={ITEM_NAME_LENGTH_RANGE[1]}
          onChange={(e) => set('name', e.target.value)}
          aria-invalid={nameOk ? undefined : true}
          data-autofocus=""
          data-testid="library-edit-name"
        />
      </label>
      <div className={styles.sizes}>
        <span className={styles.label}>Width</span>
        <span className={styles.label}>Depth</span>
        <span className={styles.label}>Height</span>
        <LengthField
          label="Width"
          value={draft.widthCm}
          min={ITEM_WIDTH_RANGE[0]}
          max={ITEM_WIDTH_RANGE[1]}
          onCommit={(v) => set('widthCm', v)}
        />
        <LengthField
          label="Depth"
          value={draft.depthCm}
          min={ITEM_DEPTH_RANGE[0]}
          max={ITEM_DEPTH_RANGE[1]}
          onCommit={(v) => set('depthCm', v)}
        />
        <LengthField
          label="Height"
          value={draft.heightCm}
          min={ITEM_HEIGHT_RANGE[0]}
          max={ITEM_HEIGHT_RANGE[1]}
          onCommit={(v) => set('heightCm', v)}
        />
      </div>
      <div className={styles.row}>
        <span className={styles.label}>Elevation</span>
        <LengthField
          label="Elevation"
          value={draft.elevationCm}
          min={ITEM_ELEVATION_RANGE[0]}
          max={ITEM_ELEVATION_RANGE[1]}
          onCommit={(v) => set('elevationCm', v)}
        />
      </div>
      <div className={styles.row}>
        <span className={styles.label}>Colour</span>
        <ColorField value={draft.color} onChange={(c) => set('color', c)} label="Item colour" />
      </div>
      <label className={styles.check}>
        <input type="checkbox" checked={draft.collides} onChange={(e) => set('collides', e.target.checked)} />
        Counts for collision warnings
      </label>
      <div className={styles.footer}>
        <Button variant="ghost" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
        <Button variant="primary" type="submit" busy={busy} disabled={!nameOk} data-testid="library-edit-save">
          Save
        </Button>
      </div>
    </form>
  );
}
