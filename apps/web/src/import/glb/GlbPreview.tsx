import type { DimsCm, Quat } from '@hvm/domain';
import { Grid, OrbitControls } from '@react-three/drei';
import { Canvas, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { CanvasTexture, type Group, SRGBColorSpace } from 'three';
import { buildNormalized, type Normalized, renormalize } from '../../view3d/models/normalize';

export type CaptureThumb = () => Promise<Blob | null>;

let labelTexture: CanvasTexture | null = null;

/** "FRONT" painted on a texture and laid on the floor (text in 3D must not use a network font, A§3.3). */
function frontLabelTexture(): CanvasTexture {
  if (labelTexture) return labelTexture;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 80;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#2f6fdd';
    ctx.font = '700 56px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('FRONT', 128, 42);
  }
  labelTexture = new CanvasTexture(canvas);
  labelTexture.colorSpace = SRGBColorSpace;
  return labelTexture;
}

const BACKGROUND = '#f1efea';
const THUMB_SIZE = 256;

interface SceneProps {
  root: Group;
  orientation: Quat;
  dims: DimsCm;
  /** Changes whenever the camera should re-frame the model (new file or new orientation). */
  frameKey: string;
  onCapture: (capture: CaptureThumb) => void;
}

const normalizedByRoot = new WeakMap<Group, Normalized>();

/**
 * One wrapper per loaded model. `buildNormalized` moves `root` into a new group, so building twice for one root (React
 * StrictMode calls `useMemo` twice in development) would leave the rendered wrapper empty; this builds it once.
 */
function normalizedOf(root: Group, orientation: Quat, dims: DimsCm): Normalized {
  let normalized = normalizedByRoot.get(root);
  if (!normalized) {
    normalized = buildNormalized(root, orientation, dims);
    normalizedByRoot.set(root, normalized);
  }
  return normalized;
}

/** The model through the same `buildNormalized` code as a placement, at the entered size, on a metre grid. */
function PreviewScene({ root, orientation, dims, frameKey, onCapture }: SceneProps) {
  const { gl, scene, camera, invalidate } = useThree();
  const helpers = useRef<Group>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: orientation and dims are applied by `renormalize` below
  const normalized = useMemo(() => normalizedOf(root, orientation, dims), [root]);

  useEffect(() => {
    renormalize(normalized, root, orientation, dims);
    invalidate();
  }, [normalized, root, orientation, dims, invalidate]);

  // Re-frame only when `frameKey` changes (a new orientation), not on every size keystroke.
  // biome-ignore lint/correctness/useExhaustiveDependencies: frameKey is the trigger, dims are read once
  useEffect(() => {
    const longest = Math.max(dims.widthCm, dims.depthCm, dims.heightCm) / 100;
    const r = Math.max(longest, 0.3) * 2.6;
    camera.position.set(r * 0.75, r * 0.65, r * 1.0);
    camera.lookAt(0, dims.heightCm / 200, 0);
    invalidate();
  }, [frameKey, camera, invalidate]);

  useEffect(() => {
    onCapture(async () => {
      const group = helpers.current;
      if (group) group.visible = false;
      gl.render(scene, camera);
      const out = document.createElement('canvas');
      out.width = THUMB_SIZE;
      out.height = THUMB_SIZE;
      const ctx = out.getContext('2d');
      const src = gl.domElement;
      if (ctx && src.width > 0 && src.height > 0) {
        ctx.fillStyle = BACKGROUND;
        ctx.fillRect(0, 0, THUMB_SIZE, THUMB_SIZE);
        const k = Math.min(THUMB_SIZE / src.width, THUMB_SIZE / src.height);
        const w = src.width * k;
        const h = src.height * k;
        ctx.drawImage(src, (THUMB_SIZE - w) / 2, (THUMB_SIZE - h) / 2, w, h);
      }
      if (group) group.visible = true;
      invalidate();
      return new Promise<Blob | null>((resolve) => out.toBlob(resolve, 'image/png'));
    });
  }, [gl, scene, camera, invalidate, onCapture]);

  const frontZ = dims.depthCm / 200 + 0.3;
  return (
    <>
      <color attach="background" args={[BACKGROUND]} />
      <hemisphereLight args={['#ffffff', '#d9d2c5', 1.9]} />
      <directionalLight position={[3, 5, 4]} intensity={1.6} />
      <primitive object={normalized.group} />
      <group ref={helpers}>
        <Grid
          args={[20, 20]}
          cellSize={0.1}
          cellThickness={0.6}
          cellColor="#cfc9bd"
          sectionSize={1}
          sectionThickness={1.2}
          sectionColor="#9d9585"
          fadeDistance={14}
          infiniteGrid
        />
        {/* FRONT arrow on the floor in front of the item (+Z): glTF +Z is the item's front (R-36). */}
        <group position={[0, 0.01, frontZ]}>
          <mesh position={[0, 0, -0.1]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.025, 0.025, 0.3, 12]} />
            <meshBasicMaterial color="#2f6fdd" />
          </mesh>
          <mesh position={[0, 0, 0.12]} rotation={[Math.PI / 2, 0, 0]}>
            <coneGeometry args={[0.08, 0.16, 16]} />
            <meshBasicMaterial color="#2f6fdd" />
          </mesh>
          <mesh position={[0, 0.002, 0.36]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[0.5, 0.16]} />
            <meshBasicMaterial map={frontLabelTexture()} transparent depthWrite={false} />
          </mesh>
        </group>
      </group>
      <OrbitControls makeDefault target={[0, dims.heightCm / 200, 0]} maxPolarAngle={Math.PI / 2 - 0.02} />
    </>
  );
}

/** The import dialog's own small canvas (A§7.9). `onCapture` hands the parent a function that renders a 256 px PNG. */
export function GlbPreview(props: SceneProps) {
  return (
    <div style={{ width: '100%', height: '100%' }} data-testid="glb-preview">
      <Canvas
        frameloop="demand"
        dpr={[1, 2]}
        flat
        gl={{ antialias: true }}
        camera={{ fov: 40, near: 0.02, far: 200, position: [2, 1.6, 2.6] }}
      >
        <PreviewScene {...props} />
      </Canvas>
    </div>
  );
}
