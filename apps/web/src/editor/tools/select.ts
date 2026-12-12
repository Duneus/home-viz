import type { Tool } from './types';

/** WP-10b: hit-tests and dispatches to selectStructure (Plan setup) or selectItems (Furnish). */
export const selectTool: Tool = {
  id: 'select',
  cursor: () => 'default',
  hint: () => '',
};
