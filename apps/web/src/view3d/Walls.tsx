import { useEffect, useMemo } from 'react';
import { useStore } from 'zustand';
import { selectGeometry, selectRenderDoc } from '../store/selectors';
import { buildWallsGeometry, CUTAWAY_HEIGHT_CM } from './geometry/wallsGeometry';
import { publishStat } from './sceneHandle';
import { useSceneStore } from './sceneStore';

/** ONE merged BufferGeometry from the shared wall geometry (openings are holes, A§7.8); rebuilt on structure change. */
export function Walls() {
  const store = useSceneStore();
  const geo = useStore(store, selectGeometry);
  const walls = useStore(store, (s) => selectRenderDoc(s).walls);
  const cutaway = useStore(store, (s) => selectRenderDoc(s).settings.cutaway);

  const geometry = useMemo(
    () => buildWallsGeometry(geo, walls, { cutawayHeightCm: cutaway ? CUTAWAY_HEIGHT_CM : null }),
    [geo, walls, cutaway],
  );
  useEffect(() => () => geometry.dispose(), [geometry]);

  const triangles = (geometry.attributes.position?.count ?? 0) / 3;
  useEffect(() => {
    const box = geometry.boundingBox;
    publishStat('wall-triangles', triangles);
    publishStat(
      'wall-bounds',
      box && !box.isEmpty()
        ? [box.min.x, box.min.y, box.min.z, box.max.x, box.max.y, box.max.z].map((n) => n.toFixed(2)).join(',')
        : '',
    );
    publishStat('cutaway', cutaway);
  }, [geometry, triangles, cutaway]);

  if (triangles === 0) return null;
  return (
    <mesh geometry={geometry} castShadow receiveShadow name="walls">
      <meshStandardMaterial vertexColors roughness={0.92} metalness={0} />
    </mesh>
  );
}
