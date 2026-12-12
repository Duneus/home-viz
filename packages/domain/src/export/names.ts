import { notImplemented } from '../model/errors';

const WP = 'WP-07';

export const slugify: (s: string) => string = () => notImplemented('slugify', WP);
/** R-66 */
export const exportFileName: (project: string, layout: string, kind: '2d' | '3d' | 'items', date: Date) => string =
  () => notImplemented('exportFileName', WP);
