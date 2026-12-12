import type { DragEvent, ReactNode } from 'react';
import { encodeItemDrag, ITEM_DRAG_MIME, type ItemDragPayload } from '../../editor/actions/itemSpecs';
import { Plus } from '../../ui/icons';
import styles from './ItemsPanel.module.css';

export interface ItemTileProps {
  /** What a click adds and a drag carries. */
  payload: ItemDragPayload;
  thumb: ReactNode;
  subtitle: string;
  onAdd(): void;
  testId?: string;
  /** Small buttons shown over the tile's corner on hover or focus (edit, delete). */
  actions?: ReactNode;
}

/**
 * One item of the catalog or library: click it to add the item at the centre of the view, or drag it onto the plan
 * (R-33). The drag carries the whole spec, so the drop handlers never look anything up.
 */
export function ItemTile({ payload, thumb, subtitle, onAdd, testId, actions }: ItemTileProps) {
  const onDragStart = (e: DragEvent<HTMLButtonElement>) => {
    e.dataTransfer.setData(ITEM_DRAG_MIME, encodeItemDrag(payload));
    e.dataTransfer.setData('text/plain', payload.spec.name);
    e.dataTransfer.effectAllowed = 'copy';
  };
  return (
    <li className={styles.tile}>
      <button
        type="button"
        className={styles.tileMain}
        draggable
        onDragStart={onDragStart}
        onClick={onAdd}
        aria-label={`Add ${payload.spec.name}`}
        title={`Add ${payload.spec.name}: click, or drag onto the plan`}
        data-testid={testId}
      >
        <span className={styles.thumb}>
          {thumb}
          <span className={styles.addBadge} aria-hidden="true">
            <Plus size={12} strokeWidth={3} />
          </span>
        </span>
        <span className={styles.tileName}>{payload.spec.name}</span>
        <span className={styles.tileSize}>{subtitle}</span>
      </button>
      {actions && <span className={styles.tileActions}>{actions}</span>}
    </li>
  );
}

/** "160×200×100 cm" as shown under a tile. */
export const sizeText = (s: { widthCm: number; depthCm: number; heightCm: number }): string =>
  `${s.widthCm}×${s.depthCm}×${s.heightCm} cm`;
