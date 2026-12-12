// @vitest-environment jsdom
import type { ProjectBundle, ProjectSummary } from '@hvm/shared';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../src/api/client';
import * as endpoints from '../../src/api/endpoints';
import { HomeScreen } from '../../src/home/HomeScreen';
import * as importStub from '../../src/import/startImportFromHome';
import { ToastRegion } from '../../src/ui/Toast';
import { clearToasts } from '../../src/ui/toastStore';

vi.mock('../../src/api/endpoints');
vi.mock('../../src/import/startImportFromHome');

const project = (id: string, name: string, updatedAt: string): ProjectSummary => ({
  id,
  name,
  createdAt: updatedAt,
  updatedAt,
  thumbnailUrl: null,
  hasPlan: false,
});

const flat = project('p1', 'Flat on Długa', '2026-12-10T10:00:00.000Z');
const studio = project('p2', 'Studio', '2026-12-11T10:00:00.000Z');

const list = vi.mocked(endpoints.listProjects);

beforeEach(() => {
  vi.resetAllMocks();
  clearToasts();
  window.history.replaceState(null, '', '/');
});

const renderHome = () =>
  render(
    <>
      <HomeScreen />
      <ToastRegion />
    </>,
  );

describe('HomeScreen', () => {
  it('lists projects, most recently modified first, after the New project card', async () => {
    list.mockResolvedValue([flat, studio]);
    renderHome();
    const cards = await screen.findAllByTestId('project-card');
    expect(cards.map((c) => within(c).getByText(/Flat on|Studio/).textContent)).toEqual(['Studio', 'Flat on Długa']);
    expect(screen.getByTestId('new-project-card')).toBeTruthy();
    expect(screen.getByText('2 projects')).toBeTruthy();
    expect(
      within(cards[0] as HTMLElement)
        .getByRole('link')
        .getAttribute('href'),
    ).toBe('/p/p2');
  });

  it('shows the empty state with the drop zone when there are no projects', async () => {
    list.mockResolvedValue([]);
    renderHome();
    expect(await screen.findByText('Create your first project')).toBeTruthy();
    expect(screen.getByTestId('drop-zone')).toBeTruthy();
    expect(screen.queryByTestId('project-grid')).toBeNull();
  });

  it('shows the full-page "Can\'t reach the local server" state and Retry reloads', async () => {
    list.mockRejectedValueOnce(new ApiError('network', 'Failed to fetch'));
    renderHome();
    expect(await screen.findByText("Can't reach the local server")).toBeTruthy();
    expect(screen.getByText(/pnpm dev/)).toBeTruthy();

    list.mockResolvedValue([flat]);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Flat on Długa')).toBeTruthy();
    expect(screen.queryByText("Can't reach the local server")).toBeNull();
  });

  it('shows other load failures with the server message instead of the unreachable state', async () => {
    list.mockRejectedValueOnce(new ApiError('http', 'Database is locked', 500, 'INTERNAL'));
    renderHome();
    expect(await screen.findByText("Couldn't load your projects")).toBeTruthy();
    expect(screen.getByText('Database is locked')).toBeTruthy();
  });

  describe('create', () => {
    beforeEach(() => list.mockResolvedValue([flat]));

    it('rejects an empty or too long name without calling the server', async () => {
      const user = userEvent.setup();
      renderHome();
      await user.click(await screen.findByTestId('new-project-card'));
      const dialog = screen.getByRole('dialog');
      await user.click(within(dialog).getByRole('button', { name: 'Create project' }));
      expect(within(dialog).getByRole('alert').textContent).toBe('Give the project a name.');

      const input = within(dialog).getByLabelText('Project name');
      await user.type(input, 'x'.repeat(81));
      expect(within(dialog).getByRole('alert').textContent).toMatch(/80 characters or fewer/);
      expect((within(dialog).getByRole('button', { name: 'Create project' }) as HTMLButtonElement).disabled).toBe(true);
      expect(endpoints.createProject).not.toHaveBeenCalled();
    });

    it('creates the project (trimmed) and opens it', async () => {
      vi.mocked(endpoints.createProject).mockResolvedValue({ project: { ...flat, id: 'new1' } } as ProjectBundle);
      const user = userEvent.setup();
      renderHome();
      await user.click(await screen.findByTestId('new-project-card'));
      await user.type(screen.getByLabelText('Project name'), '  My flat  {Enter}');
      await waitFor(() => expect(window.location.pathname).toBe('/p/new1'));
      expect(endpoints.createProject).toHaveBeenCalledExactlyOnceWith('My flat');
    });

    it('keeps the dialog open and shows the server message when creating fails', async () => {
      vi.mocked(endpoints.createProject).mockRejectedValue(new ApiError('http', 'Disk is full', 500, 'INTERNAL'));
      const user = userEvent.setup();
      renderHome();
      await user.click(await screen.findByTestId('new-project-card'));
      await user.type(screen.getByLabelText('Project name'), 'A{Enter}');
      expect(await screen.findByText('Disk is full')).toBeTruthy();
      expect(screen.getByRole('dialog')).toBeTruthy();
      expect(window.location.pathname).toBe('/');
    });

    it('Esc closes the dialog', async () => {
      const user = userEvent.setup();
      renderHome();
      await user.click(await screen.findByTestId('new-project-card'));
      fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    });
  });

  it('renames a project and keeps the list sorted', async () => {
    list.mockResolvedValue([studio, flat]);
    vi.mocked(endpoints.renameProject).mockResolvedValue({
      ...flat,
      name: 'Renamed',
      updatedAt: '2026-12-12T09:00:00.000Z',
    });
    const user = userEvent.setup();
    renderHome();
    await user.click(await screen.findByRole('button', { name: 'Actions for Flat on Długa' }));
    await user.click(screen.getByRole('menuitem', { name: 'Rename' }));
    const input = screen.getByLabelText('Project name') as HTMLInputElement;
    expect(input.value).toBe('Flat on Długa');
    await user.clear(input);
    await user.type(input, 'Renamed{Enter}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(endpoints.renameProject).toHaveBeenCalledExactlyOnceWith('p1', 'Renamed');
    const names = screen.getAllByTestId('project-card').map((c) => within(c).getByRole('link').textContent);
    expect(names[0]).toContain('Renamed');
  });

  it('delete asks for confirmation naming the project, then removes it', async () => {
    list.mockResolvedValue([studio, flat]);
    vi.mocked(endpoints.deleteProject).mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderHome();
    await user.click(await screen.findByRole('button', { name: 'Actions for Studio' }));
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }));
    const dialog = screen.getByTestId('delete-dialog');
    expect(within(dialog).getByText('Studio').tagName).toBe('STRONG');
    expect(endpoints.deleteProject).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Delete project' }));
    await waitFor(() => expect(screen.queryByTestId('delete-dialog')).toBeNull());
    expect(endpoints.deleteProject).toHaveBeenCalledExactlyOnceWith('p2');
    expect(screen.getAllByTestId('project-card')).toHaveLength(1);
    expect(screen.getByText('Deleted "Studio".')).toBeTruthy();
  });

  it('cancelling the delete dialog keeps the project', async () => {
    list.mockResolvedValue([studio]);
    const user = userEvent.setup();
    renderHome();
    await user.click(await screen.findByRole('button', { name: 'Actions for Studio' }));
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByTestId('delete-dialog')).toBeNull();
    expect(endpoints.deleteProject).not.toHaveBeenCalled();
    expect(screen.getAllByTestId('project-card')).toHaveLength(1);
  });

  it('a failing delete keeps the dialog open with the error; a 404 counts as deleted', async () => {
    list.mockResolvedValue([studio]);
    vi.mocked(endpoints.deleteProject).mockRejectedValueOnce(new ApiError('http', 'Disk error', 500, 'INTERNAL'));
    const user = userEvent.setup();
    renderHome();
    await user.click(await screen.findByRole('button', { name: 'Actions for Studio' }));
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Delete project' }));
    expect(await screen.findByText('Disk error')).toBeTruthy();
    expect(screen.getByTestId('delete-dialog')).toBeTruthy();

    vi.mocked(endpoints.deleteProject).mockRejectedValueOnce(new ApiError('http', 'gone', 404, 'NOT_FOUND'));
    await user.click(screen.getByRole('button', { name: 'Delete project' }));
    await waitFor(() => expect(screen.queryByTestId('project-card')).toBeNull());
  });

  describe('drop zone', () => {
    const plan = new File(['x'], 'plan.png', { type: 'image/png' });

    it('hands a dropped file to startImportFromHome with working createProject/navigate deps', async () => {
      list.mockResolvedValue([]);
      vi.mocked(endpoints.createProject).mockResolvedValue({ project: { ...flat, id: 'imp1' } } as ProjectBundle);
      vi.mocked(importStub.startImportFromHome).mockImplementation(async (_file, deps) => {
        const { id } = await deps.createProject('plan');
        deps.navigate(`/p/${id}`);
      });
      renderHome();
      const zone = await screen.findByTestId('drop-zone');
      fireEvent.drop(zone, { dataTransfer: { types: ['Files'], files: [plan] } });
      await waitFor(() => expect(window.location.pathname).toBe('/p/imp1'));
      expect(vi.mocked(importStub.startImportFromHome).mock.calls[0]?.[0]).toBe(plan);
    });

    it('also takes a file chosen with Browse…', async () => {
      list.mockResolvedValue([]);
      vi.mocked(importStub.startImportFromHome).mockResolvedValue(undefined);
      renderHome();
      await screen.findByTestId('drop-zone');
      await userEvent.setup().upload(screen.getByTestId('drop-zone-input'), plan);
      await waitFor(() => expect(importStub.startImportFromHome).toHaveBeenCalledTimes(1));
    });

    it('ignores drags that carry no files', async () => {
      list.mockResolvedValue([]);
      renderHome();
      const zone = await screen.findByTestId('drop-zone');
      fireEvent.drop(zone, { dataTransfer: { types: ['text/plain'], files: [] } });
      expect(importStub.startImportFromHome).not.toHaveBeenCalled();
    });

    it('tells the user when the import cannot start', async () => {
      list.mockResolvedValue([]);
      vi.mocked(importStub.startImportFromHome).mockRejectedValue(
        new Error('not implemented: startImportFromHome (WP-10c)'),
      );
      renderHome();
      const zone = await screen.findByTestId('drop-zone');
      fireEvent.drop(zone, { dataTransfer: { types: ['Files'], files: [plan] } });
      // jsdom hides [popover] content (no showPopover), so look through the hidden-ness filter.
      const toast = await screen.findByRole('alert', { hidden: true });
      expect(toast.textContent).toContain("Couldn't start a project from this file");
      expect(screen.getByRole('button', { name: 'Browse…' })).toBeTruthy(); // usable again
    });
  });
});
