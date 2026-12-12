// @vitest-environment jsdom
import { createDefaultDoc, DEFAULT_VIEW_STATE } from '@hvm/domain';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AppStoreProvider, createAppStore } from '../src/store/store';
import { View3D } from '../src/view3d/View3D';

const doc = createDefaultDoc({ layoutId: 'layout-1', createdAt: '2026-01-01T00:00:00.000Z' });
const store = () => createAppStore({ projectId: 'p', doc, view: DEFAULT_VIEW_STATE, plan: null, modelAssets: [] });

describe('View3D (jsdom, no WebGL)', () => {
  it('renders an empty container without a project store', () => {
    render(<View3D />);
    expect(screen.getByTestId('view3d')).toBeTruthy();
    expect(screen.queryByTestId('view3d-needs-scale')).toBeNull();
  });

  it('asks for the scale before the plan is calibrated, instead of showing a scene', () => {
    render(
      <AppStoreProvider store={store()}>
        <View3D />
      </AppStoreProvider>,
    );
    expect(screen.getByText('Set the scale first')).toBeTruthy();
    expect(screen.queryByTestId('view3d-toolbar')).toBeNull();
  });
});
