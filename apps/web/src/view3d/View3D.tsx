import { useEffect } from 'react';
import { registerPerfHooks } from '../testing/perfHooks';
import { registerView3dHooks } from '../testing/view3dHooks';
import { SceneRoot } from './SceneRoot';

/** WP-11: <Canvas frameloop="demand"> hosting SceneRoot, WebGL-loss overlay with Retry. Scaffold: an empty box. */
export function View3D() {
  useEffect(() => {
    const unregister = [registerView3dHooks(), registerPerfHooks()];
    return () => {
      for (const off of unregister) off();
    };
  }, []);
  return (
    <div data-testid="view3d">
      <SceneRoot />
    </div>
  );
}
