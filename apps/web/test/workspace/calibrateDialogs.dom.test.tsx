// @vitest-environment jsdom
import { type Calibration, createDefaultDoc } from '@hvm/domain';
import type { PlanFileDto } from '@hvm/shared';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resetCalibrateTool } from '../../src/editor/tools/calibrate';
import { askLength, calibrationUi, closeCalibrationDialogs, submitLength } from '../../src/editor/tools/calibrateFlow';
import { type AppStoreApi, createAppStore } from '../../src/store/store';
import { RecalibrateDialog } from '../../src/workspace/RecalibrateDialog';
import { wall } from '../support/stubOps';

const PLAN: PlanFileDto = {
  id: 'plan-1',
  originalName: 'plan.png',
  mime: 'image/png',
  sizeBytes: 1,
  originalUrl: '/o',
  rasterUrl: '/r',
  widthPx: 2000,
  heightPx: 1500,
  originalWidthPx: 2000,
  originalHeightPx: 1500,
  pdfPageCount: null,
  downscaled: false,
};
const FIRST: Calibration = { p1: { x: 0, y: 0 }, p2: { x: 600, y: 0 }, lengthCm: 500 };

function makeProject(calibration: Calibration | null, content = false): AppStoreApi {
  const doc = createDefaultDoc({ layoutId: 'layout-1', createdAt: '2026-01-01T00:00:00.000Z' });
  doc.calibration = calibration;
  if (content) doc.walls.w1 = wall('w1', 0, 0, 300, 0);
  return createAppStore({
    projectId: 'proj',
    doc,
    view: {
      step: 'setup',
      viewMode: '2d',
      activeLayoutId: 'layout-1',
      camera2D: null,
      camera3D: null,
      planHidden: false,
    },
    plan: PLAN,
    modelAssets: [],
  });
}

let store: AppStoreApi;
afterEach(() => {
  cleanup();
  resetCalibrateTool(store);
  closeCalibrationDialogs();
});
beforeEach(() => {
  store = makeProject(null);
});

const line = (px: number) => ({ store, p1: { x: 100, y: 100 }, p2: { x: 100 + px, y: 100 } });

describe('the length prompt (R-11, R-12)', () => {
  it('asks how long the line is, previews the scale, and sets it on Enter', async () => {
    render(<RecalibrateDialog />);
    act(() => askLength(line(600)));
    const user = userEvent.setup();
    expect(screen.getByRole('dialog').textContent).toContain('600 px');
    expect(screen.getByTestId('calibrate-submit').hasAttribute('disabled')).toBe(true);

    await user.type(screen.getByTestId('calibrate-length'), '500');
    expect(screen.getByTestId('calibrate-summary').textContent).toContain('1 px = 0.83 cm');
    expect(screen.getByTestId('calibrate-summary').textContent).toContain('16.7 m');
    await user.keyboard('{Enter}');
    expect(store.getState().doc.calibration).toEqual({ p1: { x: 100, y: 100 }, p2: { x: 700, y: 100 }, lengthCm: 500 });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('accepts metres', async () => {
    render(<RecalibrateDialog />);
    act(() => askLength(line(600)));
    await userEvent.setup().type(screen.getByTestId('calibrate-length'), '5 m{Enter}');
    expect(store.getState().doc.calibration?.lengthCm).toBe(500);
  });

  it('says what is wrong with text that is not a length and does not submit it', async () => {
    render(<RecalibrateDialog />);
    act(() => askLength(line(600)));
    const user = userEvent.setup();
    await user.type(screen.getByTestId('calibrate-length'), 'abc{Enter}');
    expect(screen.getByRole('alert').textContent).toContain('Enter a length like 500');
    expect(store.getState().doc.calibration).toBeNull();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('warns about a short reference line (< 50 px) but still lets the user go on', async () => {
    render(<RecalibrateDialog />);
    act(() => askLength(line(40)));
    await userEvent.setup().type(screen.getByTestId('calibrate-length'), '100');
    expect(screen.getByTestId('calibrate-warning').textContent).toContain('Short reference line');
    expect(screen.getByTestId('calibrate-submit').hasAttribute('disabled')).toBe(false);
  });

  it('warns about an unusual scale and offers "Keep this scale" or "Measure again"', async () => {
    render(<RecalibrateDialog />);
    act(() => askLength(line(600)));
    const user = userEvent.setup();
    await user.type(screen.getByTestId('calibrate-length'), '5');
    expect(screen.getByTestId('calibrate-warning').textContent).toContain('Unusual scale');
    expect(screen.getByTestId('calibrate-submit').textContent).toBe('Keep this scale');
    expect(screen.getByTestId('calibrate-cancel').textContent).toBe('Measure again');
    await user.click(screen.getByTestId('calibrate-submit'));
    expect(store.getState().doc.calibration?.lengthCm).toBe(5);
  });

  it('Cancel closes the prompt, drops the line and leaves the scale unset', async () => {
    render(<RecalibrateDialog />);
    act(() => askLength(line(600)));
    store.getState().setOverlay({ kind: 'calibrate', p1: { x: 100, y: 100 }, cursor: { x: 700, y: 100 } });
    await userEvent.setup().click(screen.getByTestId('calibrate-cancel'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(store.getState().toolOverlay).toBeNull();
    expect(store.getState().doc.calibration).toBeNull();
  });
});

describe('the recalibrate dialog (R-13)', () => {
  it('shows the change in percent and the effect, and recalibrates on confirm', async () => {
    store = makeProject(FIRST, true);
    render(<RecalibrateDialog />);
    act(() => submitLength({ store, p1: { x: 0, y: 0 }, p2: { x: 600, y: 0 } }, 550));
    expect(screen.getByTestId('recalibrate-percent').textContent).toBe(
      'Everything traced from the plan grows by 10.0 %',
    );
    const text = screen.getByTestId('recalibrate-dialog').textContent ?? '';
    expect(text).toContain('1 wall');
    expect(text).toContain('Heights and furniture sizes');
    expect(screen.queryByTestId('recalibrate-big-change')).toBeNull();
    expect(store.getState().doc.walls.w1?.b.x).toBe(300); // nothing happens before the user confirms

    await userEvent.setup().click(screen.getByTestId('recalibrate-confirm'));
    expect(store.getState().doc.walls.w1?.b.x).toBeCloseTo(330, 9);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('recommends reviewing the walls for a change of more than 10 %', () => {
    store = makeProject(FIRST, true);
    render(<RecalibrateDialog />);
    act(() => submitLength({ store, p1: { x: 0, y: 0 }, p2: { x: 600, y: 0 } }, 400));
    expect(screen.getByTestId('recalibrate-percent').textContent).toContain('shrinks by 20.0 %');
    expect(screen.getByTestId('recalibrate-big-change').textContent).toContain('delete them and detect again');
  });

  it('lists walls that would disappear', () => {
    store = makeProject(FIRST, true);
    render(<RecalibrateDialog />);
    act(() => submitLength({ store, p1: { x: 0, y: 0 }, p2: { x: 600, y: 0 } }, 0.5));
    expect(screen.getByTestId('recalibrate-dialog').textContent).toContain('shorter than 1 cm and will be removed');
  });

  it('refuses a scale outside the supported area: message shown, confirm disabled', () => {
    store = makeProject(FIRST, true);
    render(<RecalibrateDialog />);
    act(() => submitLength({ store, p1: { x: 0, y: 0 }, p2: { x: 600, y: 0 } }, 5e8));
    expect(screen.getByTestId('recalibrate-error').textContent).toContain('outside the supported area');
    expect(screen.getByTestId('recalibrate-confirm').hasAttribute('disabled')).toBe(true);
  });

  it('Cancel changes nothing', async () => {
    store = makeProject(FIRST, true);
    render(<RecalibrateDialog />);
    act(() => submitLength({ store, p1: { x: 0, y: 0 }, p2: { x: 600, y: 0 } }, 550));
    await userEvent.setup().click(screen.getByTestId('recalibrate-cancel'));
    expect(calibrationUi.getState().confirm).toBeNull();
    expect(store.getState().doc.calibration).toEqual(FIRST);
    expect(store.getState().history.past).toEqual([]);
  });
});
