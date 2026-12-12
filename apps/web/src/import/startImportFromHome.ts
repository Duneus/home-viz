import type { Id } from '@hvm/domain';
import { inspectPlanFile, projectNameFor } from './planImport';

/** A plan dropped on Home, waiting for the workspace of its new project to pick it up. */
let pending: { projectId: Id; file: File } | null = null;

/** Called by the import flow when a workspace opens: the file Home handed over for this project, once. */
export function takePendingImport(projectId: Id): File | null {
  if (pending?.projectId !== projectId) return null;
  const { file } = pending;
  pending = null;
  return file;
}

/**
 * Home's empty-state drop zone (WP-03) creates the project, navigates, then hands the dropped File to this flow
 * (project name = file name; `ImportPlanFlow` picks the file up when the workspace opens). The file is checked first,
 * so an unsupported file never leaves an empty project behind: the error reaches the drop zone, which shows it.
 */
export async function startImportFromHome(
  file: File,
  deps: { createProject(name: string): Promise<{ id: Id }>; navigate(to: string): void },
): Promise<void> {
  await inspectPlanFile(file);
  const { id } = await deps.createProject(projectNameFor(file.name));
  pending = { projectId: id, file };
  deps.navigate(`/p/${id}`);
}
