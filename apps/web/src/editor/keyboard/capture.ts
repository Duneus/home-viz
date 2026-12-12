import { notImplemented } from '@hvm/domain';

/** Handler of the modal capture stack. true = the key was consumed. */
export type KeyCaptureHandler = (e: KeyboardEvent) => boolean;

/**
 * Push a modal key handler (walk mode takes everything except Esc; an active wall chain takes digits, Backspace,
 * Enter). Returns the function that removes it. WP-10a implements the stack.
 */
export const pushCapture: (handler: KeyCaptureHandler) => () => void = () => notImplemented('pushCapture', 'WP-10a');
