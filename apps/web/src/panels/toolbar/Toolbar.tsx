import type { ComponentType } from 'react';
import { runAction } from '../../editor/actions/run';
import type { ActionId } from '../../editor/actions/types';
import { actionAvailability, availabilityInput } from '../../editor/availability';
import { type ToolId, useAppStore, useAppStoreApi } from '../../store/store';
import {
  AppWindow,
  BrickWall,
  DoorOpen,
  Hand,
  type LucideProps,
  MousePointer2,
  Ruler,
  Scaling,
  ScanSearch,
} from '../../ui/icons';
import { Tooltip } from '../../ui/Tooltip';
import styles from './Toolbar.module.css';

interface ToolbarEntry {
  action: ActionId;
  /** null for buttons that run an action instead of switching the tool ("Detect walls"). */
  tool: ToolId | null;
  label: string;
  caption: string;
  key: string;
  Icon: ComponentType<LucideProps>;
  steps: readonly ('setup' | 'furnish')[];
}

const BOTH = ['setup', 'furnish'] as const;
const SETUP = ['setup'] as const;

/** Plan §5.2: Plan setup offers every tool plus "Detect walls"; Furnish offers Select, Pan and Measure. */
export const TOOLBAR_ENTRIES: readonly ToolbarEntry[] = [
  {
    action: 'toolSelect',
    tool: 'select',
    label: 'Select',
    caption: 'Select',
    key: 'V',
    Icon: MousePointer2,
    steps: BOTH,
  },
  { action: 'toolPan', tool: 'pan', label: 'Pan', caption: 'Pan', key: 'H', Icon: Hand, steps: BOTH },
  {
    action: 'toolCalibrate',
    tool: 'calibrate',
    label: 'Calibrate',
    caption: 'Calibrate',
    key: 'C',
    Icon: Scaling,
    steps: SETUP,
  },
  { action: 'toolWall', tool: 'wall', label: 'Draw wall', caption: 'Wall', key: 'W', Icon: BrickWall, steps: SETUP },
  { action: 'toolDoor', tool: 'door', label: 'Door', caption: 'Door', key: 'D', Icon: DoorOpen, steps: SETUP },
  { action: 'toolWindow', tool: 'window', label: 'Window', caption: 'Window', key: 'N', Icon: AppWindow, steps: SETUP },
  { action: 'toolMeasure', tool: 'measure', label: 'Measure', caption: 'Measure', key: 'M', Icon: Ruler, steps: BOTH },
  {
    action: 'detectWalls',
    tool: null,
    label: 'Detect walls',
    caption: 'Detect',
    key: '',
    Icon: ScanSearch,
    steps: SETUP,
  },
];

/** Tool strip (left). Disabled tools stay focusable and explain why in their tooltip (R-14). */
export function Toolbar() {
  const store = useAppStoreApi();
  const input = useAppStore(availabilityInput);
  const activeTool = useAppStore((s) => s.tool);
  return (
    <nav className={styles.toolbar} aria-label="Tools" data-testid="toolbar">
      {TOOLBAR_ENTRIES.filter((e) => e.steps.includes(input.step)).map(
        ({ action, tool, label, caption, key, Icon }) => {
          const availability = actionAvailability(input, action);
          const active = tool !== null && tool === activeTool;
          const named = key ? `${label} (${key})` : label;
          return (
            <Tooltip
              key={action}
              placement="bottom"
              text={availability.enabled ? named : `${named}: ${availability.reason ?? 'Not available'}`}
            >
              <button
                type="button"
                className={`${styles.tool} ${active ? styles.active : ''} ${tool === null ? styles.action : ''}`}
                aria-label={label}
                aria-pressed={tool === null ? undefined : active}
                aria-disabled={!availability.enabled || undefined}
                data-testid={`tool-${action}`}
                onClick={() => runAction(store, action)}
              >
                <Icon size={20} aria-hidden="true" />
                <span className={styles.caption}>{caption}</span>
              </button>
            </Tooltip>
          );
        },
      )}
    </nav>
  );
}
