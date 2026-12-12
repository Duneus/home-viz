import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import styles from './Png2dDialog.module.css';
import { MAX_PNG2D_SIDE_PX, PNG2D_SCALES, type Png2dOptions, type Png2dSize } from './png2dOptions';

interface DialogProps {
  initial: Png2dOptions;
  estimate(options: Png2dOptions): Png2dSize;
  onDone(options: Png2dOptions | null): void;
}

function Png2dDialog({ initial, estimate, onDone }: DialogProps) {
  const [options, setOptions] = useState(initial);
  const size = estimate(options);
  const set = (patch: Partial<Png2dOptions>) => setOptions((o) => ({ ...o, ...patch }));
  const check = (key: 'image' | 'labels' | 'legend', label: string) => (
    <label className={styles.check}>
      <input
        type="checkbox"
        checked={options[key]}
        onChange={(e) => set({ [key]: e.target.checked })}
        data-testid={`png2d-${key}`}
      />
      {label}
    </label>
  );
  return (
    <Dialog
      open
      onClose={() => onDone(null)}
      title="Export the plan as a picture"
      size="sm"
      testId="png2d-dialog"
      footer={
        <>
          <Button variant="ghost" onClick={() => onDone(null)}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => onDone(options)} data-autofocus="" data-testid="png2d-export">
            Export
          </Button>
        </>
      }
    >
      <div className={styles.form}>
        {check('image', 'Plan image under the walls')}
        {check('labels', 'Item names')}
        {check('legend', 'Numbered legend')}
        <fieldset className={styles.scales}>
          <legend className={styles.label}>Pixels per cm</legend>
          {PNG2D_SCALES.map((scale) => (
            <label key={scale} className={styles.check}>
              <input
                type="radio"
                name="png2d-scale"
                checked={options.pxPerCm === scale}
                onChange={() => set({ pxPerCm: scale })}
                data-testid={`png2d-scale-${scale}`}
              />
              {scale}
            </label>
          ))}
        </fieldset>
        <p className={styles.size} data-testid="png2d-size">
          {size.width} × {size.height} px
          {size.capped
            ? ` (capped: ${Math.round(size.effectivePxPerCm * 100) / 100} px per cm, the longest side is at most ${MAX_PNG2D_SIDE_PX} px)`
            : ''}
        </p>
        <p className={styles.note}>The picture always has the title and a 1 m scale bar.</p>
      </div>
    </Dialog>
  );
}

/** Opens the options dialog on top of the app; resolves with the chosen options, or null when it was dismissed. */
export function askPng2dOptions(
  initial: Png2dOptions,
  estimate: DialogProps['estimate'],
): Promise<Png2dOptions | null> {
  return new Promise((resolve) => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const onDone = (options: Png2dOptions | null) => {
      root.unmount();
      host.remove();
      resolve(options);
    };
    root.render(<Png2dDialog initial={initial} estimate={estimate} onDone={onDone} />);
  });
}
