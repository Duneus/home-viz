// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { WorkspaceScreen } from '../src/workspace/WorkspaceScreen';

describe('WorkspaceScreen scaffold (jsdom)', () => {
  it('mounts every placeholder without throwing', () => {
    render(<WorkspaceScreen projectId="p1" compare={null} />);
    expect(screen.getByTestId('workspace')).toBeTruthy();
    expect(screen.getByTestId('plan-view')).toBeTruthy();
    expect(screen.getByTestId('view3d')).toBeTruthy();
    expect(screen.getByTestId('status-bar')).toBeTruthy();
  });

  it('shows the compare placeholder instead of the plan view for ?compare=a,b', () => {
    render(<WorkspaceScreen projectId="p1" compare={['a', 'b']} />);
    expect(screen.queryByTestId('plan-view')).toBeNull();
  });
});
