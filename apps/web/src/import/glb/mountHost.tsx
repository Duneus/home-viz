import { createRoot } from 'react-dom/client';
import { GlbImportHost } from './GlbImportDialog';

/** Renders the import dialog into a detached root appended to the body (see `openGlbImport`). */
export function mountGlbImportHost(): void {
  const container = document.createElement('div');
  container.dataset.glbImportHost = '';
  document.body.append(container);
  createRoot(container).render(<GlbImportHost />);
}
