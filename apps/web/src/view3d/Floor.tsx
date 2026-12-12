import { useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import { SRGBColorSpace, Texture } from 'three';
import { useStore } from 'zustand';
import { selectCmPerPx, selectRenderDoc } from '../store/selectors';
import { publishStat } from './sceneHandle';
import { selectSceneBounds } from './sceneSelectors';
import { useSceneStore } from './sceneStore';

/** The floor extends this far (m) beyond the walls and items so the model never ends at a hard edge. */
const MARGIN_M = 1;
/** The plan image lies this far above the floor (m); polygon offset takes care of the depth precision. */
const PLAN_LIFT_M = 0.002;

interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

/** Floor plane (R-53): the plan texture over the raster's world extent when `floorShowsPlan`, else `floorColor`. */
export function Floor() {
  const store = useSceneStore();
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  const settings = useStore(store, (s) => selectRenderDoc(s).settings);
  const bounds = useStore(store, selectSceneBounds);
  const raster = useStore(store, (s) => s.raster);
  const cmPerPx = useStore(store, selectCmPerPx);

  const planRect: Rect | null = useMemo(
    () =>
      raster && cmPerPx
        ? { x0: 0, z0: 0, x1: (raster.widthPx * cmPerPx) / 100, z1: (raster.heightPx * cmPerPx) / 100 }
        : null,
    [raster, cmPerPx],
  );

  const ground: Rect = useMemo(() => {
    const rects: Rect[] = [{ x0: bounds.min[0], z0: bounds.min[2], x1: bounds.max[0], z1: bounds.max[2] }];
    if (planRect) rects.push(planRect);
    return {
      x0: Math.min(...rects.map((r) => r.x0)) - MARGIN_M,
      z0: Math.min(...rects.map((r) => r.z0)) - MARGIN_M,
      x1: Math.max(...rects.map((r) => r.x1)) + MARGIN_M,
      z1: Math.max(...rects.map((r) => r.z1)) + MARGIN_M,
    };
  }, [bounds, planRect]);

  const showPlan = settings.floorShowsPlan && raster !== null && planRect !== null;
  // The raster worker creates the bitmap with imageOrientation 'flipY' (A§7.8), so it maps straight onto the plane.
  const texture = useMemo(() => {
    if (!showPlan || !raster) return null;
    const t = new Texture(raster.texture.bitmap);
    t.colorSpace = SRGBColorSpace;
    t.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
    t.needsUpdate = true;
    return t;
  }, [showPlan, raster, gl]);
  useEffect(() => () => texture?.dispose(), [texture]);

  useEffect(() => {
    publishStat('floor', texture ? 'plan' : 'color');
    invalidate();
  }, [texture, invalidate]);

  return (
    <>
      <mesh
        name="floor"
        rotation={[-Math.PI / 2, 0, 0]}
        position={[(ground.x0 + ground.x1) / 2, 0, (ground.z0 + ground.z1) / 2]}
        receiveShadow
      >
        <planeGeometry args={[ground.x1 - ground.x0, ground.z1 - ground.z0]} />
        <meshStandardMaterial color={settings.floorColor} roughness={0.95} metalness={0} />
      </mesh>
      {texture && planRect && (
        <mesh
          name="floor-plan"
          rotation={[-Math.PI / 2, 0, 0]}
          position={[(planRect.x0 + planRect.x1) / 2, PLAN_LIFT_M, (planRect.z0 + planRect.z1) / 2]}
          receiveShadow
        >
          <planeGeometry args={[planRect.x1 - planRect.x0, planRect.z1 - planRect.z0]} />
          <meshStandardMaterial
            map={texture}
            roughness={0.95}
            metalness={0}
            polygonOffset
            polygonOffsetFactor={-2}
            polygonOffsetUnits={-2}
          />
        </mesh>
      )}
    </>
  );
}
