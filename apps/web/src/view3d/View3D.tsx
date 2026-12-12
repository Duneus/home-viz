import { Canvas } from '@react-three/fiber';
import { Component, type DragEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { viewActions } from '../editor/actions/view';
import { selectRenderDoc } from '../store/selectors';
import type { AppStoreApi } from '../store/store';
import { registerPerfHooks } from '../testing/perfHooks';
import { registerView3dHooks } from '../testing/view3dHooks';
import { CAMERA_FOV_DEG } from './cameraPresets';
import { handleSceneDrop } from './interaction/dropItem';
import { SceneRoot } from './SceneRoot';
import { getSceneHandle, setStatsElement } from './sceneHandle';
import { rayFromClient } from './sceneRay';
import { SceneStoreContext } from './sceneStore';
import { useOptionalAppStoreApi } from './useOptionalStore';
import styles from './View3D.module.css';

/** Shown when WebGL is missing or was lost (A§7: 2D keeps working). */
function Unavailable({ onRetry }: { onRetry: () => void }) {
  return (
    <div className={styles.overlay} role="alert" data-testid="view3d-unavailable">
      <h2>3D view unavailable</h2>
      <p>The graphics context was lost or is not available. Your plan and items are safe; the 2D view still works.</p>
      <button type="button" className={styles.tool} onClick={onRetry} data-testid="view3d-retry">
        Retry
      </button>
    </div>
  );
}

/** Shown until the plan is calibrated: before that the document has no real-world scale (R-14). */
function NeedsScale() {
  return (
    <div className={styles.overlay} data-testid="view3d-needs-scale">
      <h2>Set the scale first</h2>
      <p>Calibrate the plan in the 2D view by marking a distance you know. The 3D view appears right after.</p>
    </div>
  );
}

/** Catches errors thrown while creating the WebGL renderer (no GPU, blocked WebGL). */
class CanvasBoundary extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch() {
    this.props.onError();
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

function Toolbar({ store }: { store: AppStoreApi }) {
  const cutaway = useStore(store, (s) => selectRenderDoc(s).settings.cutaway);
  const run = (action: keyof typeof viewActions) => () => viewActions[action]({ store });
  return (
    <div className={styles.toolbar} role="toolbar" aria-label="3D camera" data-testid="view3d-toolbar">
      <button type="button" className={styles.tool} onClick={run('cameraTop')} title="Top view">
        Top
      </button>
      <button type="button" className={styles.tool} onClick={run('cameraIso')} title="Isometric view">
        Iso
      </button>
      <button type="button" className={styles.tool} onClick={run('cameraFit')} title="Fit the plan in view">
        Fit
      </button>
      <span className={styles.divider} aria-hidden="true" />
      <button
        type="button"
        className={styles.tool}
        aria-pressed={cutaway}
        onClick={run('toggleCutaway')}
        title="Show walls at 100 cm"
        data-testid="cutaway-toggle"
      >
        Cutaway
      </button>
    </div>
  );
}

function Scene({ store }: { store: AppStoreApi }) {
  const [attempt, setAttempt] = useState(0);
  const [unavailable, setUnavailable] = useState(false);
  const shadows = useStore(store, (s) => selectRenderDoc(s).settings.shadows);
  const calibrated = useStore(store, (s) => s.doc.calibration !== null);
  const markUnavailable = useCallback(() => setUnavailable(true), []);
  const retry = () => {
    setUnavailable(false);
    setAttempt((n) => n + 1); // remounts the Canvas: a new renderer and a new WebGL context
  };

  const onDragOver = (e: DragEvent) => {
    if (e.dataTransfer?.types.length) e.preventDefault(); // accept drops from the Items panel (R-33)
  };
  const onDrop = (e: DragEvent) => {
    const handle = getSceneHandle();
    if (!handle) return;
    e.preventDefault();
    handleSceneDrop(e.nativeEvent, {
      store,
      ray: rayFromClient(handle, e.clientX, e.clientY),
      layoutId: store.getState().view.activeLayoutId,
    });
  };

  if (!calibrated) return <NeedsScale />;
  if (unavailable) return <Unavailable onRetry={retry} />;
  return (
    <>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a drop target (R-33); the canvas has no keyboard role */}
      <div className={styles.canvas} onDragOver={onDragOver} onDrop={onDrop}>
        <CanvasBoundary key={attempt} onError={markUnavailable}>
          <Canvas
            frameloop="demand"
            shadows={shadows ? 'percentage' : false}
            dpr={[1, 2]}
            flat
            gl={{ antialias: true }}
            camera={{ fov: CAMERA_FOV_DEG, near: 0.05, far: 500, position: [8, 8, 8] }}
          >
            <SceneStoreContext.Provider value={store}>
              <SceneRoot onContextLost={markUnavailable} />
            </SceneStoreContext.Provider>
          </Canvas>
        </CanvasBoundary>
      </div>
      <Toolbar store={store} />
    </>
  );
}

/** `<Canvas frameloop="demand">` hosting the scene, the camera toolbar and the WebGL-loss overlay with Retry. */
export function View3D() {
  const store = useOptionalAppStoreApi();
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setStatsElement(root.current);
    const unregister = [registerView3dHooks(), registerPerfHooks()];
    return () => {
      setStatsElement(null);
      for (const off of unregister) off();
    };
  }, []);

  return (
    <div ref={root} className={styles.root} data-testid="view3d">
      {store && <Scene store={store} />}
    </div>
  );
}
