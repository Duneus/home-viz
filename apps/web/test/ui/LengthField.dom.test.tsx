// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { LengthField } from '../../src/ui/LengthField';

function setup(props: { value?: number; min?: number; max?: number; allowNegative?: boolean } = {}) {
  const onCommit = vi.fn();
  const utils = render(
    <LengthField label="Wall length" value={props.value ?? 160} min={10} max={2000} onCommit={onCommit} {...props} />,
  );
  const input = screen.getByRole('textbox', { name: 'Wall length' }) as HTMLInputElement;
  return { onCommit, input, user: userEvent.setup(), ...utils };
}

function Harness() {
  const [v, setV] = useState(160);
  return (
    <>
      <LengthField label="Len" value={v} onCommit={setV} />
      <button type="button" onClick={() => setV(300)}>
        external
      </button>
    </>
  );
}

describe('LengthField (R-29)', () => {
  it('shows the committed value in cm with a unit suffix', () => {
    const { input } = setup({ value: 160.5 });
    expect(input.value).toBe('160.5');
    expect(screen.getByText('cm')).toBeTruthy();
  });

  it('commits a plain number on Enter as centimetres', async () => {
    const { input, user, onCommit } = setup();
    await user.clear(input);
    await user.type(input, '250{Enter}');
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(250);
    expect(input.getAttribute('aria-invalid')).toBeNull();
  });

  it.each([
    ['250cm', 250],
    ['2.5m', 250],
    ['2,5 m', 250],
    ['  300  ', 300],
  ])('parses %j as %d cm', async (text, expected) => {
    const { input, user, onCommit } = setup();
    await user.clear(input);
    await user.type(input, `${text}{Enter}`);
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(expected);
  });

  it('commits valid text on blur', async () => {
    const { input, user, onCommit } = setup();
    await user.clear(input);
    await user.type(input, '1.8m');
    await user.tab();
    expect(onCommit).toHaveBeenCalledExactlyOnceWith(180);
  });

  it.each(['abc', '', '12 inches', '--5', '1.2.3m'])(
    'marks %j invalid (red outline) and does not commit',
    async (text) => {
      const { input, user, onCommit } = setup();
      await user.clear(input);
      if (text) await user.type(input, text);
      await user.keyboard('{Enter}');
      await user.tab();
      expect(input.getAttribute('aria-invalid')).toBe('true');
      expect(input.parentElement?.className).toMatch(/invalid/);
      expect(onCommit).not.toHaveBeenCalled();
      expect(input.value).toBe(text); // the bad text stays visible so the user can fix it
    },
  );

  it('rejects values outside min/max with the range in the message', async () => {
    const { input, user, onCommit } = setup();
    await user.clear(input);
    await user.type(input, '5{Enter}');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByRole('alert').textContent).toBe('Must be at least 10');
    await user.clear(input);
    await user.type(input, '30m{Enter}');
    expect(screen.getByRole('alert').textContent).toBe('Must be at most 2000');
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('Esc reverts to the committed value and clears the error', async () => {
    const { input, user, onCommit } = setup();
    await user.clear(input);
    await user.type(input, 'nonsense');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    await user.keyboard('{Escape}');
    expect(input.value).toBe('160');
    expect(input.getAttribute('aria-invalid')).toBeNull();
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('does not commit when the typed value equals the current one', async () => {
    const { input, user, onCommit } = setup();
    await user.clear(input);
    await user.type(input, '1.6m{Enter}');
    expect(onCommit).not.toHaveBeenCalled();
    expect(input.value).toBe('160');
  });

  it('steps with the arrow keys (Shift = x10) and clamps to min/max', async () => {
    const { input, user, onCommit } = setup({ value: 15 });
    input.focus();
    await user.keyboard('{ArrowUp}');
    expect(onCommit).toHaveBeenLastCalledWith(16);
    await user.keyboard('{Shift>}{ArrowDown}{/Shift}');
    expect(onCommit).toHaveBeenLastCalledWith(10); // 15 - 10 = 5, clamped to min
  });

  it('shows the new value after the parent applies the commit, and re-syncs on outside changes', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const input = screen.getByRole('textbox', { name: 'Len' }) as HTMLInputElement;
    await user.clear(input);
    await user.type(input, '2m{Enter}');
    expect(input.value).toBe('200');
    await user.clear(input);
    await user.type(input, 'oops');
    await user.click(screen.getByRole('button', { name: 'external' }));
    expect(input.value).toBe('300');
    expect(input.getAttribute('aria-invalid')).toBeNull();
  });

  it('accepts a negative coordinate only when allowNegative is set', async () => {
    const strict = setup();
    await strict.user.clear(strict.input);
    await strict.user.type(strict.input, '-5{Enter}');
    expect(strict.onCommit).not.toHaveBeenCalled();
    strict.unmount();

    const coords = render(<LengthField label="X" value={0} allowNegative onCommit={strict.onCommit} />);
    const x = coords.getByRole('textbox', { name: 'X' });
    await strict.user.clear(x);
    await strict.user.type(x, '-1.5m{Enter}');
    expect(strict.onCommit).toHaveBeenCalledExactlyOnceWith(-150);
  });
});
