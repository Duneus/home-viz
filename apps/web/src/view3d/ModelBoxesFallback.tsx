import { countModelBoxes, fillModelBoxInstances } from './geometry/instances';
import { InstanceLayer, type InstanceSource } from './InstanceLayer';
import { type ItemInputs, selectItemInputs } from './sceneSelectors';

const SOURCE: InstanceSource<ItemInputs> = {
  select: selectItemInputs,
  count: ([placements]) => countModelBoxes(placements),
  fill: ([placements, warned], out) => fillModelBoxInstances(placements, warned, out),
};

/** Plain W x D x H boxes for model placements, until WP-41 renders the GLBs. One instanced draw call. */
export function ModelBoxesFallback() {
  return <InstanceLayer name="model-boxes" shape="box" source={SOURCE} />;
}
