import { countPartInstances, fillPartInstances, type PartShape } from './geometry/instances';
import { InstanceLayer, type InstanceSource } from './InstanceLayer';
import { type ItemInputs, selectItemInputs } from './sceneSelectors';

const partsSource = (shape: PartShape): InstanceSource<ItemInputs> => ({
  select: selectItemInputs,
  count: ([placements]) => countPartInstances(placements, shape),
  fill: ([placements, warned], out) => fillPartInstances(placements, shape, warned, out),
});

const BOX_SOURCE = partsSource('box');
const CYLINDER_SOURCE = partsSource('cylinder');

/** Two InstancedMeshes (unit box, unit cylinder) for every part of every catalog and box item (A§7.8). */
export function ProceduralItems() {
  return (
    <>
      <InstanceLayer name="item-boxes" shape="box" source={BOX_SOURCE} />
      <InstanceLayer name="item-cylinders" shape="cylinder" source={CYLINDER_SOURCE} />
    </>
  );
}
