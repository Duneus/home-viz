import { addsNewColor, MAX_COLOR_SAMPLES, sampleRasterColor } from '../../detection/sampleColor';
import { selectCmPerPx } from '../../store/selectors';
import type { Tool } from './types';

/**
 * Eyedropper (R-16): each click on a wall adds its colour to the detection samples. The tool stays active so several
 * tones can be picked; the dialog lists the samples and ends the tool.
 */
export const eyedropperTool: Tool = {
  id: 'eyedropper',
  cursor: () => 'crosshair',
  hint: (s) => {
    const n = s.detectionUi.draftParams.colorSamples.length;
    return n === 0
      ? 'Click on a wall to pick its colour'
      : `${n} picked. Click another wall tone, or press Esc when done`;
  },
  onPointerDown(i, { store }) {
    if (i.button !== 0) return;
    const s = store.getState();
    const scale = selectCmPerPx(s);
    if (!s.raster || scale === null) {
      s.pushToast({ kind: 'info', text: 'The plan image is still loading.' });
      return;
    }
    const color = sampleRasterColor(s.raster, i.world.x / scale, i.world.y / scale);
    if (!color) return;
    const { draftParams } = s.detectionUi;
    if (draftParams.colorSamples.length >= MAX_COLOR_SAMPLES) {
      s.pushToast({ kind: 'info', text: `${MAX_COLOR_SAMPLES} samples are enough. Remove one to pick another.` });
      return;
    }
    if (!addsNewColor(draftParams.colorSamples, color)) return;
    s.setDetectionUi({ draftParams: { ...draftParams, colorSamples: [...draftParams.colorSamples, color] } });
  },
};
