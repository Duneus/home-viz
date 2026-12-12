import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { GATED_SET, NOISY_SET, REPORT_SET, type SynthOptions, type SynthVariant, TIMING_SET } from '../src/synth';
import { buildPlan, fixtureName } from './build';
import { encodePng } from './png-io';

const VARIANTS: SynthVariant[] = [
  'clean-filled',
  'clean-hatched-fine',
  'light-fill',
  'shaded-touching',
  'outlined',
  'hatched-coarse',
];
const SETS: Record<string, readonly SynthOptions[]> = {
  gated: GATED_SET,
  timing: TIMING_SET,
  noisy: NOISY_SET,
  report: REPORT_SET,
};

function main(): void {
  const { values } = parseArgs({
    options: {
      variant: { type: 'string' },
      seed: { type: 'string', default: '1' },
      noisy: { type: 'boolean', default: false },
      set: { type: 'string' },
      out: { type: 'string', default: 'fixtures/synthetic' },
    },
    allowPositionals: true,
    args: process.argv.slice(2).filter((a) => a !== '--'),
  });
  let list: readonly SynthOptions[];
  if (values.set) {
    const set = SETS[values.set];
    if (!set) throw new Error(`unknown --set ${values.set}; use ${Object.keys(SETS).join('|')}`);
    list = set;
  } else {
    const seed = Number(values.seed);
    const variants = values.variant ? [values.variant as SynthVariant] : VARIANTS;
    list = variants.map((variant) => ({
      seed,
      variant,
      ...(values.noisy ? { noisy: { rotateDeg: 1.5, gaussianSigma: 8, blurPx: 0.8 } } : {}),
    }));
  }
  const out = resolve(process.cwd(), values.out ?? 'fixtures/synthetic');
  mkdirSync(out, { recursive: true });
  for (const o of list) {
    const name = fixtureName(o);
    const plan = buildPlan(o);
    writeFileSync(join(out, `${name}.png`), encodePng(plan.image));
    writeFileSync(join(out, `${name}.json`), `${JSON.stringify({ ...plan.truth, raster: `${name}.png` }, null, 2)}\n`);
    console.log(`${name}: ${plan.image.width}x${plan.image.height} px, ${plan.truth.walls.length} walls`);
  }
}

main();
