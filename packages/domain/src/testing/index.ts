import { itemFixtures } from './items';
import { layoutFixtures } from './layouts';
import { structureFixtures } from './structure';

export * from './arbitraries';
export * from './calibrationOpArbitraries';
export * from './docInvariants';
export * from './itemOpArbitraries';
export * from './opArbitraries';

/** All fixture document builders (A§4.12); each owner fills its own file. */
export const fixtureDoc = { ...structureFixtures, ...itemFixtures, ...layoutFixtures };
