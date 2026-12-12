import { notImplemented, type Rgb } from '@hvm/domain';

/** CIE76 via Lab. */
export const deltaE76: (a: Rgb, b: Rgb) => number = () => notImplemented('deltaE76', 'WP-04b');
