import type { Placement } from '@hvm/domain';
import { Html } from '@react-three/drei';
import { useMemo } from 'react';
import { EdgesGeometry } from 'three';
import { useStore } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { selectActivePlacements } from '../store/selectors';
import { modelCache, modelPhase } from './models/cache';
import { hatchedBoxGeometry, hatchTexture } from './models/hatch';
import { selectWarnedIds } from './sceneSelectors';
import { useSceneStore } from './sceneStore';

const EDGE_COLOR = '#b4443c';
const WARNED_COLOR = '#e5484d';

const BADGE_STYLE = {
  padding: '2px 8px',
  borderRadius: 4,
  background: 'rgba(255, 255, 255, 0.92)',
  border: '1px solid #c4554d',
  color: '#8f2f28',
  font: '600 11px system-ui, sans-serif',
  whiteSpace: 'nowrap',
  pointerEvents: 'none',
} as const;

function MissingBox({ placement: p, warned }: { placement: Placement; warned: boolean }) {
  const w = p.widthCm / 100;
  const h = p.heightCm / 100;
  const d = p.depthCm / 100;
  const geometry = useMemo(() => hatchedBoxGeometry(w, h, d), [w, h, d]);
  const edges = useMemo(() => new EdgesGeometry(geometry), [geometry]);
  return (
    <group
      name="model-missing"
      position={[p.xCm / 100, p.elevationCm / 100 + h / 2, p.yCm / 100]}
      rotation={[0, (-p.rotationDeg * Math.PI) / 180, 0]}
    >
      <mesh geometry={geometry} castShadow receiveShadow>
        <meshStandardMaterial map={hatchTexture()} color={warned ? WARNED_COLOR : '#ffffff'} roughness={0.9} />
      </mesh>
      <lineSegments geometry={edges}>
        <lineBasicMaterial color={warned ? WARNED_COLOR : EDGE_COLOR} />
      </lineSegments>
      <Html position={[0, h / 2, 0]} center zIndexRange={[5, 0]} style={{ pointerEvents: 'none' }}>
        <span style={BADGE_STYLE} data-testid="model-missing-badge">
          Model file missing
        </span>
      </Html>
    </group>
  );
}

/**
 * Hatched W x D x H boxes with a "Model file missing" badge for placements whose GLB cannot be loaded (A§7). They
 * stay movable and are still exported; only the picture is a placeholder. Rare, so plain React meshes, not instances.
 */
export function MissingModelBoxes() {
  const store = useSceneStore();
  const states = useStore(modelCache, (s) => s.states);
  const missing = useStore(
    store,
    useShallow((s) =>
      selectActivePlacements(s).filter((p) => p.kind === 'model' && modelPhase(states, p) === 'missing'),
    ),
  );
  const warned = useStore(store, selectWarnedIds);
  return (
    <>
      {missing.map((p) => (
        <MissingBox key={p.id} placement={p} warned={warned.has(p.id)} />
      ))}
    </>
  );
}
