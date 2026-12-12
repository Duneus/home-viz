import {
  applyHeightToAllWalls,
  type Id,
  setWallLength,
  setWallProps,
  splitWall,
  WALL_HEIGHT_RANGE,
  WALL_THICKNESS_RANGE,
} from '@hvm/domain';
import { useMemo } from 'react';
import { ACTIONS } from '../../editor/actions/registry';
import { newId, pushUndoToast, runStructureOp } from '../../editor/actions/structure';
import { selectRenderDoc } from '../../store/selectors';
import { useAppStore, useAppStoreApi } from '../../store/store';
import { Button } from '../../ui/Button';
import { Trash2 } from '../../ui/icons';
import { LengthField } from '../../ui/LengthField';
import { commonValue, Row } from './parts';
import styles from './StructureInspector.module.css';

/** The shortest wall the inspector accepts (the domain's own floor is 1 cm). */
const MIN_TYPED_LENGTH_CM = 5;
const EMPTY: readonly Id[] = [];

/** Length, thickness and height of the selected wall(s) (R-23, R-29), "apply to all", split and delete. */
export function WallInspector() {
  const store = useAppStoreApi();
  const ids = useAppStore((s) => (s.selection.kind === 'structure' ? s.selection.wallIds : EMPTY));
  const walls = useAppStore((s) => selectRenderDoc(s).walls);
  const selected = useMemo(() => ids.flatMap((id) => (walls[id] ? [walls[id]] : [])), [ids, walls]);
  const only = selected.length === 1 ? selected[0] : undefined;

  if (selected.length === 0) return null;
  const lengthOf = (w: (typeof selected)[number]) => Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
  const thickness = commonValue(selected.map((w) => w.thicknessCm));
  const height = commonValue(selected.map((w) => w.heightCm));
  const wallIds = selected.map((w) => w.id);

  const setProps = (patch: { thicknessCm?: number; heightCm?: number }, label: string) =>
    runStructureOp(store, label, (d) => {
      for (const id of wallIds) setWallProps(d, id, patch);
    });

  const applyHeightToAll = (heightCm: number) => {
    const count = Object.keys(store.getState().doc.walls).length;
    if (runStructureOp(store, 'Set the height of all walls', (d) => applyHeightToAllWalls(d, heightCm))) {
      pushUndoToast(
        store,
        `Set the height of ${count} ${count === 1 ? 'wall' : 'walls'} to ${Math.round(heightCm)} cm.`,
      );
    }
  };

  const split = (id: Id, length: number) => {
    const newWallId = newId();
    runStructureOp(store, 'Split wall', (d) => splitWall(d, id, length / 2, newWallId));
  };

  return (
    <div className={styles.group} data-testid="wall-inspector">
      <h3 className={styles.heading}>{only ? 'Wall' : `${selected.length} walls`}</h3>
      {only ? (
        <Row label="Length">
          <LengthField
            label="Wall length"
            value={lengthOf(only)}
            min={MIN_TYPED_LENGTH_CM}
            max={100_000}
            decimals={1}
            testId="wall-length"
            onCommit={(v) => runStructureOp(store, 'Set wall length', (d) => setWallLength(d, only.id, v))}
          />
        </Row>
      ) : (
        <Row label="Total length">
          <span>{Math.round(selected.reduce((sum, w) => sum + lengthOf(w), 0))} cm</span>
        </Row>
      )}
      <Row label="Thickness" mixed={thickness === null}>
        <LengthField
          label="Wall thickness"
          value={thickness ?? (selected[0]?.thicknessCm as number)}
          min={WALL_THICKNESS_RANGE[0]}
          max={WALL_THICKNESS_RANGE[1]}
          testId="wall-thickness"
          onCommit={(v) => setProps({ thicknessCm: v }, 'Set wall thickness')}
        />
      </Row>
      <Row label="Height" mixed={height === null}>
        <LengthField
          label="Wall height"
          value={height ?? (selected[0]?.heightCm as number)}
          min={WALL_HEIGHT_RANGE[0]}
          max={WALL_HEIGHT_RANGE[1]}
          testId="wall-height"
          onCommit={(v) => setProps({ heightCm: v }, 'Set wall height')}
        />
      </Row>
      {height !== null && (
        <div className={styles.buttons}>
          <Button size="sm" onClick={() => applyHeightToAll(height)} data-testid="apply-height-all">
            Use this height for all walls
          </Button>
        </div>
      )}
      {only && (
        <p className={styles.caption}>
          {only.source === 'auto'
            ? `Detected${only.confidence === null ? '' : ` (confidence ${Math.round(only.confidence * 100)} %)`}`
            : 'Drawn by hand'}
        </p>
      )}
      <div className={styles.buttons}>
        {only && (
          <Button size="sm" onClick={() => split(only.id, lengthOf(only))} data-testid="split-wall">
            Split in the middle
          </Button>
        )}
        <Button
          size="sm"
          variant="danger"
          icon={<Trash2 size={14} aria-hidden="true" />}
          onClick={() => ACTIONS.deleteSelection.run({ store })}
          data-testid="delete-selection"
        >
          Delete
        </Button>
      </div>
    </div>
  );
}
