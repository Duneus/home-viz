import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
  type BenchFixture,
  type BenchGroup,
  type Detector,
  evaluateGates,
  type FixtureResult,
  formatReport,
  hardFailures,
  makeOracleDetector,
  parseGroundTruth,
  runFixture,
  TIMING_RUNS,
} from '../src/bench';
import { runDetection } from '../src/pipeline';
import { GATED_SET, NOISY_SET, REPORT_SET, type SynthOptions, TIMING_SET } from '../src/synth';
import { buildPlan, fixtureName } from './build';
import { decodePng } from './png-io';

const here = dirname(fileURLToPath(import.meta.url));
const REAL_DIR = resolve(here, '../../../samples/plans');
const DEFAULT_JSON = resolve(here, '../bench-results/latest.json');
const SET_NAMES = ['gated', 'timing', 'noisy', 'report', 'real', 'all'] as const;
type SetName = (typeof SET_NAMES)[number];

const DETECTORS: Record<string, Detector> = {
  real: (input) => runDetection(input),
  oracle: makeOracleDetector('oracle'),
  jittered: makeOracleDetector('jittered'),
  broken: makeOracleDetector('broken'),
};

interface Plan {
  options: SynthOptions;
  group: BenchGroup;
}

function plansFor(set: SetName): Plan[] {
  const timingNames = new Set(TIMING_SET.map(fixtureName));
  const out: Plan[] = [];
  if (set === 'gated' || set === 'all') {
    for (const o of GATED_SET) out.push({ options: o, group: 'clean' });
    for (const o of GATED_SET) if (timingNames.has(fixtureName(o))) out.push({ options: o, group: 'timing' });
  }
  if (set === 'timing' || set === 'all') for (const o of TIMING_SET) out.push({ options: o, group: 'timing' });
  if (set === 'noisy' || set === 'all') for (const o of NOISY_SET) out.push({ options: o, group: 'noisy' });
  if (set === 'report' || set === 'all') for (const o of REPORT_SET) out.push({ options: o, group: 'report' });
  return out;
}

function syntheticFixtures(set: SetName): Array<{ fx: BenchFixture; timing: boolean }> {
  const byId = new Map<string, { options: SynthOptions; groups: Set<BenchGroup> }>();
  for (const p of plansFor(set)) {
    const id = fixtureName(p.options);
    const e = byId.get(id) ?? { options: p.options, groups: new Set<BenchGroup>() };
    e.groups.add(p.group);
    byId.set(id, e);
  }
  return [...byId.entries()].map(([id, e]) => {
    const plan = buildPlan(e.options);
    return {
      fx: { id, groups: [...e.groups], image: plan.image, truth: { ...plan.truth } },
      timing: e.groups.has('timing'),
    };
  });
}

/** samples/plans/<name>.json + <name>.raster.png (R-67). A malformed JSON fails the run: it is a user error. */
function realFixtures(): BenchFixture[] {
  let names: string[] = [];
  try {
    names = readdirSync(REAL_DIR).filter((n) => n.endsWith('.json'));
  } catch {
    return [];
  }
  return names.map((n) => {
    const truth = parseGroundTruth(JSON.parse(readFileSync(join(REAL_DIR, n), 'utf8')));
    const image = decodePng(readFileSync(join(REAL_DIR, truth.raster)));
    return { id: `real:${n.replace(/\.json$/, '')}`, groups: ['real'], image, truth };
  });
}

function main(): number {
  const { values } = parseArgs({
    options: {
      set: { type: 'string', default: 'all' },
      json: { type: 'string' },
      detector: { type: 'string', default: 'real' },
    },
    allowPositionals: true,
    args: process.argv.slice(2).filter((a) => a !== '--'),
  });
  const set = values.set as SetName;
  if (!SET_NAMES.includes(set)) throw new Error(`--set must be one of ${SET_NAMES.join('|')}`);
  const detector = DETECTORS[values.detector ?? 'real'];
  if (!detector) throw new Error(`--detector must be one of ${Object.keys(DETECTORS).join('|')}`);
  const timeFactor = Number(process.env.HVM_BENCH_TIME_FACTOR ?? '1') || 1;
  const now = (): number => performance.now();

  const results: FixtureResult[] = [];
  if (set !== 'real') {
    for (const { fx, timing } of syntheticFixtures(set)) {
      process.stderr.write(`  running ${fx.id}\n`);
      results.push(runFixture(fx, detector, now, timing ? TIMING_RUNS : 1));
    }
  }
  if (set === 'real' || set === 'all') {
    for (const fx of realFixtures()) results.push(runFixture(fx, detector, now, 1));
  }

  const checks = evaluateGates(results, { timeFactor });
  console.log(`bench: detector=${values.detector} set=${set} time-factor=${timeFactor}`);
  for (const line of formatReport(results, checks)) console.log(line);

  const jsonPath = resolve(values.json ?? DEFAULT_JSON);
  mkdirSync(dirname(jsonPath), { recursive: true });
  writeFileSync(
    jsonPath,
    `${JSON.stringify({ detector: values.detector, set, timeFactor, results, checks }, null, 2)}\n`,
  );
  return hardFailures(checks).length === 0 ? 0 : 1;
}

process.exit(main());
