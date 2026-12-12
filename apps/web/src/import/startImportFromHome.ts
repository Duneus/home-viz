import { type Id, notImplemented } from '@hvm/domain';

/**
 * Home's empty-state drop zone (WP-03) creates the project, navigates, then hands the dropped File to this flow;
 * WP-10c implements it (project name = file name; ImportPlanFlow picks the file up when the workspace opens).
 */
export const startImportFromHome: (
  file: File,
  deps: { createProject(name: string): Promise<{ id: Id }>; navigate(to: string): void },
) => Promise<void> = () => notImplemented('startImportFromHome', 'WP-10c');
