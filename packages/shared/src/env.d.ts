// Pure packages compile with lib ES2023 and no ambient types. structuredClone exists in every target runtime
// (Node 24, browsers, workers), so declare it instead of pulling in DOM or Node typings.
declare function structuredClone<T>(value: T): T;
