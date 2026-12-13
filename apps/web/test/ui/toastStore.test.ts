import { afterEach, describe, expect, it } from 'vitest';
import { clearToasts, getToasts, MAX_VISIBLE_TOASTS, showToast } from '../../src/ui/toastStore';

const messages = () => getToasts().map((t) => t.message);

describe('toast store', () => {
  afterEach(clearToasts);

  it('shows at most two toasts; a new one replaces the oldest', () => {
    expect(MAX_VISIBLE_TOASTS).toBe(2);
    showToast({ message: 'one' });
    showToast({ message: 'two' });
    showToast({ message: 'three' });
    expect(messages()).toEqual(['two', 'three']);
  });

  it('merges a duplicate into one toast, moved to the newest position', () => {
    showToast({ message: 'same' });
    showToast({ message: 'other' });
    showToast({ message: 'same' });
    expect(messages()).toEqual(['other', 'same']);
  });

  it('replaces a toast with the same key', () => {
    showToast({ message: 'retrying 1', key: 'save' });
    showToast({ message: 'retrying 2', key: 'save' });
    expect(messages()).toEqual(['retrying 2']);
  });

  it('keeps a toast that stays until dismissed over a transient one', () => {
    showToast({ message: 'cannot save', kind: 'error', durationMs: null });
    showToast({ message: 'info 1' });
    showToast({ message: 'info 2' });
    expect(messages()).toEqual(['cannot save', 'info 2']);
  });

  it('plain information goes away within five seconds, one with an action keeps its time', () => {
    showToast({ message: 'long', durationMs: 9000 });
    showToast({ message: 'undoable', durationMs: 9000, action: { label: 'Undo', onClick: () => {} } });
    expect(getToasts().map((t) => t.durationMs)).toEqual([5000, 9000]);
  });
});
