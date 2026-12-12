import { useThree } from '@react-three/fiber';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { InstancedBufferAttribute, type InstancedMesh } from 'three';
import type { AppState } from '../store/store';
import type { InstanceBuffers, PartShape } from './geometry/instances';
import { publishStat } from './sceneHandle';
import { useSceneStore } from './sceneStore';

/** What an instanced layer draws: a cheap store selector plus the pure functions that fill the buffers. */
export interface InstanceSource<T extends readonly unknown[]> {
  /** Identity-stable inputs (compared element by element); the buffers are re-filled only when one changes. */
  select(s: AppState): T;
  count(input: T): number;
  fill(input: T, out: InstanceBuffers): number;
}

const INITIAL_CAPACITY = 128;

const sameInputs = (a: readonly unknown[], b: readonly unknown[]) =>
  a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * One InstancedMesh of a unit solid. Matrices and colours are written imperatively from a store subscription, so a
 * drag at 60 Hz never re-renders React. Capacity grows by doubling (the mesh is re-created, which is rare).
 */
export function InstanceLayer<T extends readonly unknown[]>({
  name,
  shape,
  source,
}: {
  name: string;
  shape: PartShape;
  source: InstanceSource<T>;
}) {
  const store = useSceneStore();
  const invalidate = useThree((s) => s.invalidate);
  const meshRef = useRef<InstancedMesh>(null);
  const inputRef = useRef<T | null>(null);
  const [capacity, setCapacity] = useState(INITIAL_CAPACITY);

  // A fresh mesh needs its colour buffer (r3f creates instanceMatrix only).
  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (mesh && !mesh.instanceColor)
      mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    return () => mesh?.dispose();
  }, [capacity]);

  const apply = useCallback(() => {
    const mesh = meshRef.current;
    const input = inputRef.current;
    if (!mesh?.instanceColor || !input) return;
    const needed = source.count(input);
    if (needed > capacity) {
      setCapacity(Math.max(capacity * 2, needed));
      return;
    }
    const count = source.fill(input, {
      matrices: mesh.instanceMatrix.array as Float32Array,
      colors: mesh.instanceColor.array as Float32Array,
    });
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
    publishStat(`${name}-instances`, count);
    invalidate();
  }, [capacity, invalidate, name, source]);

  useEffect(
    () =>
      store.subscribe(
        source.select,
        (input) => {
          inputRef.current = input;
          apply();
        },
        { equalityFn: sameInputs, fireImmediately: true },
      ),
    [store, source, apply],
  );

  return (
    <instancedMesh
      key={capacity}
      ref={meshRef}
      name={name}
      args={[undefined, undefined, capacity]}
      frustumCulled={false}
      castShadow
      receiveShadow
    >
      {shape === 'box' ? <boxGeometry args={[1, 1, 1]} /> : <cylinderGeometry args={[0.5, 0.5, 1, 28]} />}
      <meshStandardMaterial roughness={0.82} metalness={0.02} />
    </instancedMesh>
  );
}
