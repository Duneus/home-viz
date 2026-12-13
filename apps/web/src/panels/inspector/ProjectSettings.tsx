import {
  applyHeightToAllWalls,
  type ProjectSettings as Settings,
  updateSettings,
  WALL_HEIGHT_RANGE,
  WALL_THICKNESS_RANGE,
} from '@hvm/domain';
import { pushUndoToast, runStructureOp } from '../../editor/actions/structure';
import { selectRenderDoc } from '../../store/selectors';
import { useAppStore, useAppStoreApi } from '../../store/store';
import { Button } from '../../ui/Button';
import { ColorField } from '../../ui/ColorField';
import { LengthField } from '../../ui/LengthField';
import { NumberField } from '../../ui/NumberField';
import { Row } from './parts';
import styles from './StructureInspector.module.css';

/**
 * Project settings, shown while nothing is selected (plan §5.2): defaults for new walls (with "apply to all walls"),
 * the plan image, and what the 3D view shows. Every change is one undo step; a slider drag merges into one.
 */
export function ProjectSettings() {
  const store = useAppStoreApi();
  const settings = useAppStore((s) => selectRenderDoc(s).settings);
  const step = useAppStore((s) => s.view.step);
  const planHidden = useAppStore((s) => s.view.planHidden);
  const hasPlan = useAppStore((s) => s.plan !== null);
  const wallCount = useAppStore((s) => Object.keys(s.doc.walls).length);

  const change = (label: string, patch: Partial<Settings>, mergeKey?: string) =>
    runStructureOp(store, label, (d) => updateSettings(d, patch), mergeKey ? { mergeKey } : undefined);

  const applyToAll = () => {
    if (
      runStructureOp(store, 'Set the height of all walls', (d) =>
        applyHeightToAllWalls(d, settings.defaultWallHeightCm),
      )
    ) {
      pushUndoToast(
        store,
        `Set the height of ${wallCount} ${wallCount === 1 ? 'wall' : 'walls'} to ${Math.round(settings.defaultWallHeightCm)} cm.`,
      );
    }
  };

  const opacityKey = step === 'setup' ? 'planOpacitySetup' : 'planOpacityFurnish';
  const opacity = settings[opacityKey];

  return (
    <div className={styles.group} data-testid="project-settings">
      <h3 className={styles.heading}>New walls</h3>
      <Row label="Thickness">
        <LengthField
          label="Default wall thickness"
          value={settings.defaultWallThicknessCm}
          min={WALL_THICKNESS_RANGE[0]}
          max={WALL_THICKNESS_RANGE[1]}
          testId="default-thickness"
          onCommit={(v) => change('Set the default wall thickness', { defaultWallThicknessCm: v })}
        />
      </Row>
      <Row label="Height">
        <LengthField
          label="Default wall height"
          value={settings.defaultWallHeightCm}
          min={WALL_HEIGHT_RANGE[0]}
          max={WALL_HEIGHT_RANGE[1]}
          testId="default-height"
          onCommit={(v) => change('Set the default wall height', { defaultWallHeightCm: v })}
        />
      </Row>
      <div className={styles.buttons}>
        <Button size="sm" disabled={wallCount === 0} onClick={applyToAll} data-testid="apply-height-all">
          Apply height to all walls
        </Button>
      </div>
      <Row label="Snap angle">
        <NumberField
          label="Drawing angle offset"
          value={settings.dominantAngleDeg}
          min={0}
          max={89.99}
          decimals={0}
          unit="deg"
          testId="dominant-angle"
          title="Walls snap to this angle plus multiples of 45 degrees"
          onCommit={(v) => change('Set the drawing angle', { dominantAngleDeg: v })}
        />
      </Row>

      <hr className={styles.divider} />
      <h3 className={styles.heading}>Plan image</h3>
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={!planHidden}
          disabled={!hasPlan}
          data-testid="plan-visible"
          onChange={(e) => store.getState().setPlanHidden(!e.target.checked)}
        />
        Show the plan
      </label>
      <Row label={step === 'setup' ? 'Opacity' : 'Opacity (Furnish)'}>
        <input
          type="range"
          className={styles.range}
          min={0}
          max={100}
          step={5}
          value={Math.round(opacity * 100)}
          disabled={!hasPlan}
          aria-label="Plan opacity"
          data-testid="plan-opacity"
          onChange={(e) =>
            change('Set the plan opacity', { [opacityKey]: Number(e.target.value) / 100 }, `settings:${opacityKey}`)
          }
        />
      </Row>

      <hr className={styles.divider} />
      <h3 className={styles.heading}>3D view</h3>
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={settings.floorShowsPlan}
          data-testid="floor-shows-plan"
          onChange={(e) => change('Toggle the plan on the floor', { floorShowsPlan: e.target.checked })}
        />
        Show the plan on the floor
      </label>
      <ColorField
        label="Floor colour"
        value={settings.floorColor}
        testId="floor-color"
        onChange={(hex) => change('Set the floor colour', { floorColor: hex })}
      />
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={settings.shadows}
          data-testid="shadows"
          onChange={(e) => change('Toggle shadows', { shadows: e.target.checked })}
        />
        Shadows
      </label>
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={settings.cutaway}
          data-testid="cutaway"
          onChange={(e) => change('Toggle cutaway walls', { cutaway: e.target.checked })}
        />
        Cutaway walls (100 cm)
      </label>
    </div>
  );
}
