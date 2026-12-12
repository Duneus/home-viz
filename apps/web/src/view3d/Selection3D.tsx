import { useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { BufferAttribute, BufferGeometry, type LineSegments, Vector3 } from 'three';
import { selectActivePlacements } from '../store/selectors';
import { composeItemBox } from './geometry/instances';
import { UI_LAYER } from './sceneHandle';
import { useSceneStore } from './sceneStore';

/** The 12 edges of the unit box as pairs of corner indices (corner bit 0 = x, 1 = y, 2 = z). */
const BOX_EDGES: readonly (readonly [number, number])[] = [
  [0, 1],
  [2, 3],
  [4, 5],
  [6, 7],
  [0, 2],
  [1, 3],
  [4, 6],
  [5, 7],
  [0, 4],
  [1, 5],
  [2, 6],
  [3, 7],
];

const corner = (i: number, target: Vector3) => target.set(i & 1 ? 0.5 : -0.5, i & 2 ? 0.5 : -0.5, i & 4 ? 0.5 : -0.5);

/** Outlines (W x D x H box edges) of the selected items. They live on the UI layer, so exports never include them. */
export function Selection3D() {
  const store = useSceneStore();
  const invalidate = useThree((s) => s.invalidate);
  const ref = useRef<LineSegments>(null);

  useEffect(() => {
    const lines = ref.current;
    if (!lines) return;
    lines.layers.set(UI_LAYER);
    const p = new Vector3();
    return store.subscribe(
      (s) => [s.selection, selectActivePlacements(s)] as const,
      ([selection, placements]) => {
        const ids = new Set(selection.kind === 'items' ? selection.placementIds : []);
        const selected = placements.filter((pl) => ids.has(pl.id));
        const positions = new Float32Array(selected.length * BOX_EDGES.length * 6);
        let o = 0;
        for (const pl of selected) {
          const m = composeItemBox(pl, [0, pl.heightCm / 2, 0], [pl.widthCm, pl.heightCm, pl.depthCm]);
          const world = Array.from({ length: 8 }, (_, i) => corner(i, p.clone()).applyMatrix4(m));
          for (const [a, b] of BOX_EDGES) {
            world[a]?.toArray(positions, o);
            world[b]?.toArray(positions, o + 3);
            o += 6;
          }
        }
        const geometry = new BufferGeometry();
        geometry.setAttribute('position', new BufferAttribute(positions, 3));
        lines.geometry.dispose();
        lines.geometry = geometry;
        lines.visible = selected.length > 0;
        invalidate();
      },
      {
        equalityFn: (a, b) => a[0] === b[0] && a[1] === b[1],
        fireImmediately: true,
      },
    );
  }, [store, invalidate]);

  return (
    <lineSegments ref={ref} name="selection" frustumCulled={false} renderOrder={10} visible={false}>
      <bufferGeometry />
      <lineBasicMaterial color="#1d6fa5" depthTest={false} transparent opacity={0.95} />
    </lineSegments>
  );
}
