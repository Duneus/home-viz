import { DEFAULT_VIEW_STATE, type ProjectDoc, type Vec3 } from '@hvm/domain';
import { fixtureDoc } from '@hvm/domain/testing';
import { useEffect, useState } from 'react';
import { ExportMenu } from '../../export/ExportMenu';
import { type AppStoreApi, AppStoreProvider, createAppStore, type RasterHandle } from '../../store/store';
import { registerStoreHooks } from '../../testing/storeHooks';
import { applyCameraPreset } from '../applyPreset';
import type { PresetKind } from '../cameraPresets';
import { getSceneHandle } from '../sceneHandle';
import { View3D } from '../View3D';

export interface Fixture3DPageProps {
  /** `/dev/3d?fixture=n01|apartment|...`: a fixture name from @hvm/domain/testing. */
  fixture: string;
}

const ONE_CM_PER_PX = { p1: { x: 0, y: 0 }, p2: { x: 100, y: 0 }, lengthCm: 100 };
const PLAN_PX = { width: 1600, height: 1200 };

/** Builders by `?fixture=` name; `furnished` takes `?n=` (default 19: one of every catalog type). */
function buildDoc(name: string, n: number): ProjectDoc | null {
  switch (name) {
    case 'n01':
      return fixtureDoc.n01();
    case 'apartment':
      return fixtureDoc.apartment();
    case 'furnished':
      return fixtureDoc.furnished(n);
    case 'lRoom':
      return fixtureDoc.lRoom();
    case 'tJunction':
      return fixtureDoc.tJunction();
    case 'xJunction':
      return fixtureDoc.xJunction();
    case 'empty':
      return fixtureDoc.empty();
    default:
      return null;
  }
}

/** A deliberately asymmetric "plan scan" (grid, an F, a corner mark) so a flipped or mirrored floor is obvious. */
async function syntheticPlan(): Promise<RasterHandle> {
  const canvas = document.createElement('canvas');
  canvas.width = PLAN_PX.width;
  canvas.height = PLAN_PX.height;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('2D canvas unavailable');
  g.fillStyle = '#f7f4ec';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.strokeStyle = '#cfc8b8';
  g.lineWidth = 2;
  for (let x = 0; x <= canvas.width; x += 100) {
    g.moveTo(x, 0);
    g.lineTo(x, canvas.height);
  }
  for (let y = 0; y <= canvas.height; y += 100) {
    g.moveTo(0, y);
    g.lineTo(canvas.width, y);
  }
  g.stroke();
  g.fillStyle = '#b5483a';
  g.font = 'bold 320px sans-serif';
  g.fillText('F', 120, 380); // top-left of the plan; must read as an upright F from the south
  g.fillStyle = '#3a6fb5';
  g.fillRect(canvas.width - 220, canvas.height - 220, 200, 200); // bottom-right corner mark
  const bitmap = await createImageBitmap(canvas, { imageOrientation: 'flipY' });
  return {
    widthPx: canvas.width,
    heightPx: canvas.height,
    full: { kind: 'single', bitmap },
    overview: { bitmap, scale: 1 },
    texture: { bitmap, scale: 1 },
  };
}

function FixtureScene({ store, plan, preset }: { store: AppStoreApi; plan: boolean; preset: PresetKind | null }) {
  useEffect(() => registerStoreHooks(store), [store]);
  useEffect(() => {
    if (!preset) return;
    // The presets need the canvas aspect ratio, which exists once the scene has mounted.
    const timer = setInterval(() => {
      if (!getSceneHandle()) return;
      clearInterval(timer);
      applyCameraPreset(store, preset);
    }, 50);
    return () => clearInterval(timer);
  }, [store, preset]);
  useEffect(() => {
    if (!plan) return;
    let cancelled = false;
    void syntheticPlan().then((raster) => {
      if (cancelled) return;
      store.getState().setRaster(raster, 'ready');
    });
    return () => {
      cancelled = true;
    };
  }, [store, plan]);
  return (
    <AppStoreProvider store={store}>
      <div style={{ position: 'fixed', inset: 0 }}>
        <View3D />
        <div style={{ position: 'absolute', top: 12, left: 12 }}>
          <ExportMenu projectName="Fixture project" />
        </div>
      </div>
    </AppStoreProvider>
  );
}

/**
 * Renders a domain fixture in the real 3D view without a server (used by the screenshot test and for eyeballing).
 * `?fixture=name`, `&n=count` (furnished), `&plan=1` (synthetic floor texture), `&view=top|iso|fit`, `&cam=px,py,pz,tx,ty,tz` (metres), `&nocal=1`.
 * The store test hooks (`__hvm.mutateDoc`, `getDoc`) are registered, so E2E can edit the fixture.
 */
export function Fixture3DPage({ fixture }: Fixture3DPageProps) {
  const params = new URLSearchParams(window.location.search);
  const [store] = useState<AppStoreApi | null>(() => {
    const doc = buildDoc(fixture, Number(params.get('n')) || 19);
    if (!doc) return null;
    const layout = Object.values(doc.layouts).sort((a, b) => a.sortOrder - b.sortOrder)[0];
    const cam = (params.get('cam') ?? '').split(',').map(Number);
    const camera3D =
      cam.length === 6 && cam.every(Number.isFinite)
        ? { position: [cam[0], cam[1], cam[2]] as Vec3, target: [cam[3], cam[4], cam[5]] as Vec3 }
        : null;
    return createAppStore({
      projectId: 'fixture',
      // the 3D view needs a scale (R-14); `&nocal=1` keeps the fixture uncalibrated
      doc: doc.calibration || params.get('nocal') ? doc : { ...doc, calibration: ONE_CM_PER_PX },
      view: { ...DEFAULT_VIEW_STATE, viewMode: '3d', step: 'furnish', activeLayoutId: layout?.id ?? null, camera3D },
      plan: null,
      modelAssets: [],
    });
  });
  if (!store) return <p style={{ padding: 24 }}>Unknown fixture "{fixture}".</p>;
  const view = params.get('view');
  const preset = view === 'top' || view === 'iso' || view === 'fit' ? view : null;
  return <FixtureScene store={store} plan={params.get('plan') === '1'} preset={preset} />;
}
