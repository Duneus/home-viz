import { ExportMenu } from '../export/ExportMenu';
import { LayoutSwitcher } from './LayoutSwitcher';

/** WP-10b: back link, project name, step tabs, layout switcher, view modes, Compare, Export, save indicator. */
export function Header() {
  return (
    <header data-testid="workspace-header">
      <LayoutSwitcher />
      <ExportMenu />
    </header>
  );
}
