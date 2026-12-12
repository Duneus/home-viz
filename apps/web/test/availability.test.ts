import { describe, expect, it } from 'vitest';
import { ACTION_IDS } from '../src/editor/actions/types';
import {
  type AvailabilityInput,
  actionAvailability,
  availabilityInput,
  SET_SCALE_FIRST,
  stepAvailability,
  toolAvailability,
} from '../src/editor/availability';
import type { ToolId } from '../src/store/store';
import { makeStore, setCalibration, wall } from './support/stubOps';

const uncalibrated: AvailabilityInput = { calibration: null, hasPlan: true, step: 'setup', wallCount: 0 };
const calibrated: AvailabilityInput = {
  calibration: { p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 }, lengthCm: 200 },
  hasPlan: true,
  step: 'setup',
  wallCount: 3,
};
const ALL_TOOLS: ToolId[] = [
  'select',
  'pan',
  'calibrate',
  'wall',
  'door',
  'window',
  'measure',
  'detect-region',
  'eyedropper',
];

describe('availability (R-14, R-27)', () => {
  it('before calibration only Calibrate, Pan (and Select) are enabled; the rest say "Set the scale first"', () => {
    const enabled = ALL_TOOLS.filter((t) => toolAvailability(uncalibrated, t).enabled);
    expect(enabled).toEqual(['select', 'pan', 'calibrate']);
    for (const t of ['wall', 'door', 'window', 'measure', 'detect-region', 'eyedropper'] as const) {
      expect(toolAvailability(uncalibrated, t)).toEqual({ enabled: false, reason: SET_SCALE_FIRST });
    }
    expect(actionAvailability(uncalibrated, 'detectWalls').reason).toBe(SET_SCALE_FIRST);
    expect(actionAvailability(uncalibrated, 'toggleWalk').enabled).toBe(false);
    expect(stepAvailability(uncalibrated, 'furnish')).toEqual({ enabled: false, reason: SET_SCALE_FIRST });
    expect(stepAvailability(uncalibrated, 'setup').enabled).toBe(true);
  });

  it('without a plan nothing needing a plan works and the reason says so', () => {
    const noPlan = { ...uncalibrated, hasPlan: false };
    expect(toolAvailability(noPlan, 'calibrate').reason).toBe('Import a plan first');
    expect(toolAvailability(noPlan, 'wall').reason).toBe('Import a plan first');
    expect(actionAvailability(noPlan, 'importPlan').enabled).toBe(true);
    expect(actionAvailability(calibrated, 'importPlan').enabled).toBe(false);
  });

  it('calibrated Plan setup enables the drawing tools; doors and windows need a wall', () => {
    for (const t of ALL_TOOLS) expect(toolAvailability(calibrated, t).enabled).toBe(true);
    const noWalls = { ...calibrated, wallCount: 0 };
    expect(toolAvailability(noWalls, 'door')).toEqual({ enabled: false, reason: 'Draw a wall first' });
    expect(toolAvailability(noWalls, 'window').enabled).toBe(false);
    expect(toolAvailability(noWalls, 'wall').enabled).toBe(true);
  });

  it('Furnish offers only Select, Pan and Measure', () => {
    const furnish = { ...calibrated, step: 'furnish' as const };
    const enabled = ALL_TOOLS.filter((t) => toolAvailability(furnish, t).enabled);
    expect(enabled).toEqual(['select', 'pan', 'measure']);
    expect(actionAvailability(furnish, 'flipSwing').enabled).toBe(false);
    expect(actionAvailability(furnish, 'detectWalls').enabled).toBe(false);
    expect(actionAvailability(furnish, 'duplicate').enabled).toBe(true);
  });

  it('tool actions mirror their tool, recalibrate needs a calibration, every action has an answer', () => {
    expect(actionAvailability(uncalibrated, 'toolWall')).toBe(toolAvailability(uncalibrated, 'wall'));
    expect(actionAvailability(uncalibrated, 'recalibrate').enabled).toBe(false);
    expect(actionAvailability(calibrated, 'recalibrate').enabled).toBe(true);
    for (const id of ACTION_IDS) expect(typeof actionAvailability(calibrated, id).enabled).toBe('boolean');
  });

  it('results are stable references (safe as store selectors)', () => {
    expect(toolAvailability(uncalibrated, 'wall')).toBe(toolAvailability(uncalibrated, 'door'));
    expect(toolAvailability(calibrated, 'wall')).toBe(toolAvailability(calibrated, 'door'));
  });

  it('availabilityInput reads the state and is memoized on its inputs', () => {
    const store = makeStore();
    const i1 = availabilityInput(store.getState());
    expect(i1).toEqual({ calibration: null, hasPlan: false, step: 'furnish', wallCount: 2 });
    expect(availabilityInput(store.getState())).toBe(i1);
    store.getState().execute('cal', setCalibration(200));
    const i2 = availabilityInput(store.getState());
    expect(i2).not.toBe(i1);
    expect(i2.calibration?.lengthCm).toBe(200);
    store.getState().execute('wall', (d) => {
      d.walls.w3 = wall('w3');
    });
    expect(availabilityInput(store.getState()).wallCount).toBe(3);
  });
});
