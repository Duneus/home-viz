import type { AppState } from './store';

/**
 * Text behind the "Copy diagnostics" button of the save-failure toast (A§7.4): the error (with the server's zod
 * issues, if it sent any) and the op labels of the last 10 history steps.
 */
export function buildDiagnostics(
  s: Pick<AppState, 'projectId' | 'docVersion' | 'save' | 'history'>,
  at = new Date(),
): string {
  const steps = s.history.past
    .slice(-10)
    .map((step) => `  ${new Date(step.at).toISOString()}  ${step.label}`)
    .join('\n');
  return [
    `Home Viz Maker save failure, ${at.toISOString()}`,
    `project: ${s.projectId}`,
    `docVersion: ${s.docVersion}`,
    `status: ${s.save.status}`,
    `error: ${s.save.lastError ?? '(none)'}`,
    `last ${Math.min(10, s.history.past.length)} steps (oldest first):`,
    steps || '  (none)',
  ].join('\n');
}
