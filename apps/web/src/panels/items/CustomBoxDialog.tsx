import {
  ITEM_DEPTH_RANGE,
  ITEM_HEIGHT_RANGE,
  ITEM_NAME_LENGTH_RANGE,
  ITEM_WIDTH_RANGE,
  type ItemSpec,
} from '@hvm/domain';
import { useState } from 'react';
import { placeSpec } from '../../editor/actions/placeItem';
import { useAppStoreApi } from '../../store/store';
import { Button } from '../../ui/Button';
import { ColorField } from '../../ui/ColorField';
import { Dialog } from '../../ui/Dialog';
import { LengthField } from '../../ui/LengthField';
import { saveToLibrary } from '../library/libraryStore';
import styles from './CustomBoxDialog.module.css';
import { itemsPanelStore, showItemsTab, useItemsPanel } from './itemsPanelStore';

const DEFAULT_BOX = { name: 'Box', widthCm: 100, depthCm: 60, heightCm: 80, color: '#c8a276' };

/** R-31: a plain W x D x H box with a name and a colour. Added to the plan, and optionally kept in the library. */
export function CustomBoxDialog() {
  const open = useItemsPanel((s) => s.boxDialogOpen);
  const close = () => itemsPanelStore.setState({ boxDialogOpen: false });
  return (
    <Dialog open={open} onClose={close} title="Custom box" size="sm" testId="custom-box-dialog">
      <BoxForm onDone={close} />
    </Dialog>
  );
}

function BoxForm({ onDone }: { onDone: () => void }) {
  const store = useAppStoreApi();
  const [name, setName] = useState(DEFAULT_BOX.name);
  const [size, setSize] = useState({ w: DEFAULT_BOX.widthCm, d: DEFAULT_BOX.depthCm, h: DEFAULT_BOX.heightCm });
  const [color, setColor] = useState(DEFAULT_BOX.color);
  const [keep, setKeep] = useState(false);

  const trimmed = name.trim();
  const nameOk = trimmed.length >= ITEM_NAME_LENGTH_RANGE[0] && trimmed.length <= ITEM_NAME_LENGTH_RANGE[1];

  const add = () => {
    if (!nameOk) return;
    const spec: ItemSpec = {
      name: trimmed,
      kind: 'box',
      catalogType: null,
      modelAssetId: null,
      widthCm: size.w,
      depthCm: size.d,
      heightCm: size.h,
      elevationCm: 0,
      color,
      collides: true,
      notes: '',
    };
    placeSpec(store, spec);
    if (keep) void saveToLibrary(spec, () => showItemsTab('library'));
    onDone();
  };

  return (
    <form
      className={styles.form}
      onSubmit={(e) => {
        e.preventDefault();
        add();
      }}
    >
      <label className={styles.row}>
        <span className={styles.label}>Name</span>
        <input
          className={`${styles.text} ${nameOk ? '' : styles.invalid}`}
          value={name}
          maxLength={ITEM_NAME_LENGTH_RANGE[1]}
          onChange={(e) => setName(e.target.value)}
          aria-invalid={nameOk ? undefined : true}
          data-autofocus=""
          data-testid="box-name"
        />
      </label>
      <div className={styles.sizes}>
        <span className={styles.label}>Width</span>
        <span className={styles.label}>Depth</span>
        <span className={styles.label}>Height</span>
        <LengthField
          label="Width"
          value={size.w}
          min={ITEM_WIDTH_RANGE[0]}
          max={ITEM_WIDTH_RANGE[1]}
          onCommit={(w) => setSize((s) => ({ ...s, w }))}
          testId="box-width"
        />
        <LengthField
          label="Depth"
          value={size.d}
          min={ITEM_DEPTH_RANGE[0]}
          max={ITEM_DEPTH_RANGE[1]}
          onCommit={(d) => setSize((s) => ({ ...s, d }))}
          testId="box-depth"
        />
        <LengthField
          label="Height"
          value={size.h}
          min={ITEM_HEIGHT_RANGE[0]}
          max={ITEM_HEIGHT_RANGE[1]}
          onCommit={(h) => setSize((s) => ({ ...s, h }))}
          testId="box-height"
        />
      </div>
      <div className={styles.row}>
        <span className={styles.label}>Colour</span>
        <ColorField value={color} onChange={setColor} label="Box colour" />
      </div>
      <label className={styles.check}>
        <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} data-testid="box-keep" />
        Also save to the library
      </label>
      <div className={styles.footer}>
        <Button variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button variant="primary" type="submit" disabled={!nameOk} data-testid="box-add">
          Add to plan
        </Button>
      </div>
    </form>
  );
}
