// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { NumberField } from '../../src/ui/NumberField';

function setup(props: Partial<Parameters<typeof NumberField>[0]> = {}) {
  const onCommit = vi.fn();
  render(<NumberField label="Rotation" value={90} min={0} max={359} onCommit={onCommit} unit="deg" {...props} />);
  const input = screen.getByRole('textbox', { name: 'Rotation' }) as HTMLInputElement;
  return { onCommit, input, user: userEvent.setup() };
}

describe('NumberField (R-29)', () => {
  it('commits valid input on Enter and on blur', async () => {
    const { input, user, onCommit } = setup();
    await user.clear(input);
    await user.type(input, '45{Enter}');
    expect(onCommit).toHaveBeenLastCalledWith(45);
    await user.clear(input);
    await user.type(input, '12,5');
    await user.tab();
    expect(onCommit).toHaveBeenLastCalledWith(12.5);
  });

  it.each(['abc', '', '1e3', '5 m', '1.2.3'])('rejects %j: red outline, no commit', async (text) => {
    const { input, user, onCommit } = setup();
    await user.clear(input);
    if (text) await user.type(input, text);
    await user.keyboard('{Enter}');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.parentElement?.className).toMatch(/invalid/);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('rejects out-of-range values', async () => {
    const { input, user, onCommit } = setup();
    await user.clear(input);
    await user.type(input, '360{Enter}');
    expect(screen.getByRole('alert').textContent).toBe('Must be at most 359');
    await user.clear(input);
    await user.type(input, '-1{Enter}');
    expect(screen.getByRole('alert').textContent).toBe('Must be at least 0');
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('Esc reverts the draft; a second Esc leaves the field', async () => {
    const { input, user, onCommit } = setup();
    await user.clear(input);
    await user.type(input, 'zzz');
    await user.keyboard('{Escape}');
    expect(input.value).toBe('90');
    expect(input.getAttribute('aria-invalid')).toBeNull();
    expect(document.activeElement).toBe(input);
    await user.keyboard('{Escape}');
    expect(document.activeElement).not.toBe(input);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('integer mode rejects fractions', async () => {
    const { input, user, onCommit } = setup({ integer: true });
    await user.clear(input);
    await user.type(input, '12.5{Enter}');
    expect(screen.getByRole('alert').textContent).toBe('Enter a whole number');
    expect(onCommit).not.toHaveBeenCalled();
    await user.clear(input);
    await user.type(input, '12{Enter}');
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(12);
  });

  it('displays at most `decimals` digits and drops trailing zeros', () => {
    setup({ value: 1.23456, decimals: 2 });
    expect((screen.getByRole('textbox', { name: 'Rotation' }) as HTMLInputElement).value).toBe('1.23');
  });

  it('arrow keys step without floating point noise', async () => {
    const { input, user, onCommit } = setup({ value: 0.1, step: 0.1, min: 0, max: 10 });
    input.focus();
    await user.keyboard('{ArrowUp}');
    expect(onCommit).toHaveBeenLastCalledWith(0.2);
  });

  it('is inert when disabled', () => {
    const { input } = setup({ disabled: true });
    expect(input.disabled).toBe(true);
  });
});
