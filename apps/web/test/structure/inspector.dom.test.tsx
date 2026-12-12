// @vitest-environment jsdom
import { fixtureDoc } from '@hvm/domain/testing';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Inspector } from '../../src/panels/inspector/Inspector';
import { AppStoreProvider } from '../../src/store/store';
import { selectOpenings, selectWalls, setupStore, steps } from './support';

function mount(doc = fixtureDoc.withSuggestedOpenings()) {
  const store = setupStore(doc);
  render(
    <AppStoreProvider store={store}>
      <Inspector />
    </AppStoreProvider>,
  );
  return { store, user: userEvent.setup() };
}

describe('OpeningInspector: R-21 confirm by type, dismiss', () => {
  it('a suggested opening offers Door, Window, Passage and Dismiss; the guessed type is the primary button', () => {
    const { store } = mount();
    act(() => selectOpenings(store, 's-window'));
    const callout = screen.getByTestId('suggestion-callout');
    expect(within(callout).getByTestId('confirm-door')).toBeTruthy();
    expect(within(callout).getByTestId('confirm-passage')).toBeTruthy();
    expect(within(callout).getByTestId('dismiss-opening')).toBeTruthy();
    // the guess (window) is the highlighted choice
    const classes = (id: string) => within(callout).getByTestId(id).className;
    expect(classes('confirm-window')).not.toBe(classes('confirm-door'));
    expect(screen.queryByTestId('opening-type')).toBeNull(); // not confirmed yet: no type select
  });

  it('confirming as a window sets height and sill of a window in the same step', async () => {
    const { store, user } = mount();
    act(() => selectOpenings(store, 's-door'));
    await user.click(screen.getByTestId('confirm-window'));
    expect(store.getState().doc.openings['s-door']).toMatchObject({
      status: 'confirmed',
      type: 'window',
      heightCm: 120,
      sillCm: 90,
    });
    expect(steps(store)).toBe(1);
    expect(screen.queryByTestId('suggestion-callout')).toBeNull();
    expect(screen.getByTestId('opening-sill')).toBeTruthy(); // windows have a sill field
  });

  it('confirming as a passage: a passage with the passage defaults, no swing buttons', async () => {
    const { store, user } = mount();
    act(() => selectOpenings(store, 's-unknown'));
    await user.click(screen.getByTestId('confirm-passage'));
    expect(store.getState().doc.openings['s-unknown']).toMatchObject({
      status: 'confirmed',
      type: 'passage',
      heightCm: 205,
      sillCm: 0,
    });
    expect(screen.queryByTestId('flip-swing')).toBeNull();
    expect((screen.getByTestId('opening-type') as HTMLSelectElement).value).toBe('passage');
  });

  it('Dismiss deletes the suggestion; undo brings it back', async () => {
    const { store, user } = mount();
    act(() => selectOpenings(store, 's-window'));
    await user.click(screen.getByTestId('dismiss-opening'));
    expect(store.getState().doc.openings['s-window']).toBeUndefined();
    expect(store.getState().selection).toEqual({ kind: 'none' });
    act(() => store.getState().undo());
    expect(store.getState().doc.openings['s-window']).toBeDefined();
  });

  it('several suggestions can be confirmed at once', async () => {
    const { store, user } = mount();
    act(() => selectOpenings(store, 's-door', 's-window', 's-unknown'));
    await user.click(screen.getByTestId('confirm-passage'));
    const { openings } = store.getState().doc;
    expect(['s-door', 's-window', 's-unknown'].map((id) => openings[id]?.type)).toEqual([
      'passage',
      'passage',
      'passage',
    ]);
    expect(['s-door', 's-window', 's-unknown'].every((id) => openings[id]?.status === 'confirmed')).toBe(true);
    expect(steps(store)).toBe(1);
  });

  it('the type select of a confirmed opening switches the type and its dimensions', async () => {
    const { store, user } = mount();
    act(() => selectOpenings(store, 'c-door'));
    await user.selectOptions(screen.getByTestId('opening-type'), 'passage');
    expect(store.getState().doc.openings['c-door']).toMatchObject({ type: 'passage', heightCm: 205, sillCm: 0 });
    await user.selectOptions(screen.getByTestId('opening-type'), 'window');
    expect(store.getState().doc.openings['c-door']).toMatchObject({ type: 'window', heightCm: 120, sillCm: 90 });
  });

  it('width, height and position are editable; an invalid entry is refused; a width the wall cannot give is limited, with a note', async () => {
    const { store, user } = mount();
    act(() => selectOpenings(store, 'c-door'));
    const width = screen.getByTestId('opening-width');
    await user.clear(width);
    await user.type(width, '100{Enter}');
    expect(store.getState().doc.openings['c-door']?.widthCm).toBe(100);

    await user.clear(width);
    await user.type(width, '10{Enter}'); // under the 30 cm minimum
    expect(width.getAttribute('aria-invalid')).toBe('true');
    expect(store.getState().doc.openings['c-door']?.widthCm).toBe(100);
    await user.keyboard('{Escape}');

    await user.clear(width);
    await user.type(width, '900{Enter}'); // the wall is 300 cm long
    expect(store.getState().doc.openings['c-door']?.widthCm).toBeLessThan(300);
    expect(
      store
        .getState()
        .toasts.map((t) => t.text)
        .join(),
    ).toMatch(/limits this opening/);
  });

  it('flip buttons flip the swing and the hinge of a door', async () => {
    const { store, user } = mount();
    act(() => selectOpenings(store, 'c-door'));
    await user.click(screen.getByTestId('flip-swing'));
    await user.click(screen.getByTestId('flip-hinge'));
    expect(store.getState().doc.openings['c-door']).toMatchObject({ swing: 'right', hinge: 'end' });
  });
});

describe('WallInspector (R-23, R-29)', () => {
  it('typing a length moves the far end along the wall; neighbours follow', async () => {
    const { store, user } = mount(fixtureDoc.lRoom());
    act(() => selectWalls(store, 'w1'));
    const length = screen.getByTestId('wall-length') as HTMLInputElement;
    expect(length.value).toBe('400');
    await user.clear(length);
    await user.type(length, '4.5m{Enter}');
    expect(store.getState().doc.walls.w1?.b).toEqual({ x: 450, y: 0 });
    expect(store.getState().doc.walls.w2?.a).toEqual({ x: 450, y: 0 });
  });

  it('invalid input gets a red outline and is not committed; a wall cannot be made shorter than 5 cm', async () => {
    const { store, user } = mount(fixtureDoc.lRoom());
    act(() => selectWalls(store, 'w1'));
    const length = screen.getByTestId('wall-length');
    await user.clear(length);
    await user.type(length, '3 cm{Enter}');
    expect(length.getAttribute('aria-invalid')).toBe('true');
    expect(store.getState().doc.walls.w1?.b).toEqual({ x: 400, y: 0 });
    expect(steps(store)).toBe(0);
  });

  it('thickness and height apply to every selected wall in one step; mixed values are flagged', async () => {
    const doc = fixtureDoc.apartment();
    const { store, user } = mount(doc);
    act(() => selectWalls(store, 'top', 'h1'));
    expect(screen.getByText('(mixed)')).toBeTruthy(); // 20 vs 10 cm
    const thickness = screen.getByTestId('wall-thickness');
    await user.clear(thickness);
    await user.type(thickness, '15{Enter}');
    expect(store.getState().doc.walls.top?.thicknessCm).toBe(15);
    expect(store.getState().doc.walls.h1?.thicknessCm).toBe(15);
    expect(steps(store)).toBe(1);
    expect(screen.queryByText('(mixed)')).toBeNull();
  });

  it('"Use this height for all walls" sets every wall and can be undone from the toast', async () => {
    const { store, user } = mount(fixtureDoc.lRoom());
    act(() => selectWalls(store, 'w1'));
    const height = screen.getByTestId('wall-height');
    await user.clear(height);
    await user.type(height, '300{Enter}');
    await user.click(screen.getByTestId('apply-height-all'));
    expect(Object.values(store.getState().doc.walls).map((w) => w.heightCm)).toEqual([300, 300, 300, 300]);
    store.getState().toasts.at(-1)?.action?.run();
    expect(store.getState().doc.walls.w3?.heightCm).toBe(260);
  });

  it('Split in the middle makes two joined walls; Delete removes the wall', async () => {
    const { store, user } = mount(fixtureDoc.lRoom());
    act(() => selectWalls(store, 'w1'));
    await user.click(screen.getByTestId('split-wall'));
    expect(Object.keys(store.getState().doc.walls)).toHaveLength(5);
    act(() => selectWalls(store, 'w1'));
    await user.click(screen.getByTestId('delete-selection'));
    expect(store.getState().doc.walls.w1).toBeUndefined();
  });
});

describe('ProjectSettings', () => {
  it('shows while nothing is selected: defaults for new walls, apply height to all, floor toggle, shadows, cutaway', async () => {
    const { store, user } = mount(fixtureDoc.lRoom());
    expect(screen.getByTestId('project-settings')).toBeTruthy();

    const thickness = screen.getByTestId('default-thickness');
    await user.clear(thickness);
    await user.type(thickness, '20{Enter}');
    expect(store.getState().doc.settings.defaultWallThicknessCm).toBe(20);

    const height = screen.getByTestId('default-height');
    await user.clear(height);
    await user.type(height, '280{Enter}');
    expect(store.getState().doc.settings.defaultWallHeightCm).toBe(280);
    expect(store.getState().doc.walls.w1?.heightCm).toBe(260); // new walls only
    await user.click(screen.getByTestId('apply-height-all'));
    expect(store.getState().doc.walls.w1?.heightCm).toBe(280);
    expect(store.getState().doc.walls.w3?.heightCm).toBe(280);

    await user.click(screen.getByTestId('floor-shows-plan'));
    expect(store.getState().doc.settings.floorShowsPlan).toBe(false);
    await user.click(screen.getByTestId('shadows'));
    expect(store.getState().doc.settings.shadows).toBe(false);
    await user.click(screen.getByTestId('cutaway'));
    expect(store.getState().doc.settings.cutaway).toBe(true);
    act(() => store.getState().undo());
    expect(store.getState().doc.settings.cutaway).toBe(false);
  });

  it('apply height is disabled without walls, and invalid defaults are refused', async () => {
    const { store, user } = mount(fixtureDoc.empty());
    expect((screen.getByTestId('apply-height-all') as HTMLButtonElement).disabled).toBe(true);
    const height = screen.getByTestId('default-height');
    await user.clear(height);
    await user.type(height, '9000{Enter}');
    expect(height.getAttribute('aria-invalid')).toBe('true');
    expect(store.getState().doc.settings.defaultWallHeightCm).toBe(260);
  });
});
