import { CameraRig } from './CameraRig';
import { Floor } from './Floor';
import { Lights } from './Lights';
import { MissingModelBoxes } from './MissingModelBoxes';
import { ModelItems } from './ModelItems';
import { ProceduralItems } from './ProceduralItems';
import { Selection3D } from './Selection3D';
import { Walls } from './Walls';

/** WP-11: the r3f scene graph of A§7.8 (children of <Canvas>). Scaffold: mounts every part, all empty. */
export function SceneRoot() {
  return (
    <>
      <Lights />
      <Floor />
      <Walls />
      <ProceduralItems />
      <ModelItems />
      <MissingModelBoxes />
      <Selection3D />
      <CameraRig />
    </>
  );
}
