import type { Id, Placement } from '@hvm/domain';
import { useThree } from '@react-three/fiber';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Box3, InstancedBufferAttribute, type InstancedMesh, Matrix4 } from 'three';
import { composeItemBox, partColor } from '../geometry/instances';
import { publishStat } from '../sceneHandle';
import { selectItemInputs } from '../sceneSelectors';
import { useSceneStore } from '../sceneStore';
import type { ModelTemplate } from './template';

const INITIAL_CAPACITY = 8;

/** Stats mirrored as `data-model-*` (E2E and the perf check read them): instances and draw calls over all assets. */
const perAsset = new Map<Id, { instances: number; parts: number; bounds: Box3 }>();
const scratchBox = new Box3();
const scratchMatrix = new Matrix4();

/** World box (metres) of `count` instances of a template with `bounds`, from their matrices. */
function instanceBounds(bounds: Box3, matrices: Float32Array, count: number): Box3 {
  const total = new Box3();
  for (let i = 0; i < count; i++) {
    scratchMatrix.fromArray(matrices, i * 16);
    total.union(scratchBox.copy(bounds).applyMatrix4(scratchMatrix));
  }
  return total;
}

/** Publishes the totals over all assets; `entry` null forgets the asset. */
function publishModelStats(id: Id, entry: { instances: number; parts: number; bounds: Box3 } | null): void {
  if (entry === null) perAsset.delete(id);
  else perAsset.set(id, entry);
  let totalInstances = 0;
  let totalDraws = 0;
  const all = new Box3();
  for (const v of perAsset.values()) {
    totalInstances += v.instances;
    if (v.instances > 0) {
      totalDraws += v.parts;
      all.union(v.bounds);
    }
  }
  publishStat('model-instances', totalInstances);
  publishStat('model-draw-calls', totalDraws);
  publishStat(
    'model-bounds',
    all.isEmpty() ? '' : [...all.min.toArray(), ...all.max.toArray()].map((v) => v.toFixed(3)).join(','),
  );
}

/** Writes the instance matrix and colour of every placement of `assetId`; returns how many were written. */
export function fillAssetInstances(
  placements: readonly Placement[],
  assetId: Id,
  warned: ReadonlySet<Id>,
  out: { matrices: Float32Array; colors: Float32Array },
): number {
  let n = 0;
  for (const p of placements) {
    if (p.kind !== 'model' || p.modelAssetId !== assetId) continue;
    composeItemBox(p, [0, 0, 0], [p.widthCm, p.heightCm, p.depthCm]).toArray(out.matrices, n * 16);
    partColor('#ffffff', 1, warned.has(p.id)).toArray(out.colors, n * 3);
    n++;
  }
  return n;
}

export function countAssetInstances(placements: readonly Placement[], assetId: Id): number {
  let n = 0;
  for (const p of placements) if (p.kind === 'model' && p.modelAssetId === assetId) n++;
  return n;
}

/**
 * Every placement of one asset as instances of its template: one InstancedMesh per material (merged geometry), so a
 * model costs `parts` draw calls however many times it is placed. Updated imperatively from a store subscription
 * (no React render per drag step); capacity doubles by re-creating the meshes.
 */
export function AssetInstances({ assetId, template }: { assetId: Id; template: ModelTemplate }) {
  const store = useSceneStore();
  const invalidate = useThree((s) => s.invalidate);
  const meshes = useRef<(InstancedMesh | null)[]>([]);
  const inputRef = useRef<ReturnType<typeof selectItemInputs> | null>(null);
  const [capacity, setCapacity] = useState(INITIAL_CAPACITY);

  // r3f creates instanceMatrix only; the tint buffer (warnings, R-50) is ours.
  useLayoutEffect(() => {
    for (const mesh of meshes.current) {
      if (mesh && !mesh.instanceColor)
        mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    }
  }, [capacity]);

  const apply = useCallback(() => {
    const input = inputRef.current;
    const parts = meshes.current.filter((m): m is InstancedMesh => m !== null && m.instanceColor !== null);
    if (!input || parts.length === 0) return;
    const [placements, warned] = input;
    const needed = countAssetInstances(placements, assetId);
    if (needed > capacity) {
      setCapacity(Math.max(capacity * 2, needed));
      return;
    }
    const [first, ...rest] = parts;
    if (!first?.instanceColor) return;
    const count = fillAssetInstances(placements, assetId, warned, {
      matrices: first.instanceMatrix.array as Float32Array,
      colors: first.instanceColor.array as Float32Array,
    });
    first.count = count;
    first.instanceMatrix.needsUpdate = true;
    first.instanceColor.needsUpdate = true;
    for (const mesh of rest) {
      if (!mesh.instanceColor) continue;
      (mesh.instanceMatrix.array as Float32Array).set(
        (first.instanceMatrix.array as Float32Array).subarray(0, count * 16),
      );
      (mesh.instanceColor.array as Float32Array).set(
        (first.instanceColor.array as Float32Array).subarray(0, count * 3),
      );
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
    }
    publishModelStats(assetId, {
      instances: count,
      parts: template.parts.length,
      bounds: instanceBounds(template.bounds, first.instanceMatrix.array as Float32Array, count),
    });
    invalidate();
  }, [assetId, capacity, invalidate, template]);

  useEffect(() => {
    const unsubscribe = store.subscribe(
      selectItemInputs,
      (input) => {
        inputRef.current = input;
        apply();
      },
      { equalityFn: (a, b) => a[0] === b[0] && a[1] === b[1], fireImmediately: true },
    );
    return () => {
      unsubscribe();
      publishModelStats(assetId, null);
    };
  }, [store, apply, assetId]);

  return (
    <>
      {template.parts.map((part, i) => (
        <instancedMesh
          // biome-ignore lint/suspicious/noArrayIndexKey: parts are a fixed list per template
          key={`${capacity}-${i}`}
          ref={(m) => {
            meshes.current[i] = m;
          }}
          name={`model-${assetId}-${i}`}
          args={[part.geometry, part.material, capacity]}
          frustumCulled={false}
          castShadow
          receiveShadow
          dispose={null}
        />
      ))}
    </>
  );
}
