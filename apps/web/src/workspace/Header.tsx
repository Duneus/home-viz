import { useState } from 'react';
import { renameProject } from '../api/endpoints';
import { runAction } from '../editor/actions/run';
import { isMacPlatform } from '../editor/keyboard/keymap';
import { ExportMenu } from '../export/ExportMenu';
import { ProjectNameDialog } from '../home/ProjectNameDialog';
import { Link } from '../router';
import { useAppStore, useAppStoreApi } from '../store/store';
import { Button } from '../ui/Button';
import { ChevronDown, ChevronLeft, Redo2, Undo2 } from '../ui/icons';
import { Menu } from '../ui/Menu';
import { Tooltip } from '../ui/Tooltip';
import styles from './Header.module.css';
import { LayoutSwitcher } from './LayoutSwitcher';
import { SaveIndicator } from './SaveIndicator';
import { StepTabs } from './StepTabs';
import { ViewModeSwitch } from './ViewModeSwitch';

export interface HeaderProps {
  projectId: string;
  projectName: string;
  onRenamed(name: string): void;
}

function UndoRedo() {
  const store = useAppStoreApi();
  const canUndo = useAppStore((s) => s.history.past.length > 0);
  const canRedo = useAppStore((s) => s.history.future.length > 0);
  const mod = isMacPlatform() ? '⌘' : 'Ctrl+';
  return (
    <div className={styles.undoRedo}>
      <Tooltip text={`Undo (${mod}Z)`} placement="bottom">
        <Button
          variant="ghost"
          aria-label="Undo"
          disabled={!canUndo}
          data-testid="undo"
          onClick={() => runAction(store, 'undo')}
        >
          <Undo2 size={18} aria-hidden="true" />
        </Button>
      </Tooltip>
      <Tooltip text={`Redo (${mod}Shift+Z)`} placement="bottom">
        <Button
          variant="ghost"
          aria-label="Redo"
          disabled={!canRedo}
          data-testid="redo"
          onClick={() => runAction(store, 'redo')}
        >
          <Redo2 size={18} aria-hidden="true" />
        </Button>
      </Tooltip>
    </div>
  );
}

/** Back link, project name (rename), step tabs, undo/redo, layout switcher, view modes, export and the save state. */
export function Header({ projectId, projectName, onRenamed }: HeaderProps) {
  const [renaming, setRenaming] = useState(false);
  return (
    <header className={styles.header} data-testid="workspace-header">
      <Link to="/" className={styles.back}>
        <ChevronLeft size={18} aria-hidden="true" />
        Projects
      </Link>
      <Menu
        label="Project actions"
        testId="project-menu"
        align="start"
        triggerClassName={styles.nameTrigger}
        items={[{ label: 'Rename project', onSelect: () => setRenaming(true) }]}
      >
        <span className={styles.name} data-testid="project-name">
          {projectName}
        </span>
        <ChevronDown size={14} aria-hidden="true" />
      </Menu>
      <StepTabs />
      <span className={styles.spacer} />
      <UndoRedo />
      <LayoutSwitcher />
      <ViewModeSwitch />
      <ExportMenu projectName={projectName} />
      <SaveIndicator />
      <ProjectNameDialog
        open={renaming}
        mode="rename"
        initialName={projectName}
        onClose={() => setRenaming(false)}
        onSubmit={async (name) => {
          const updated = await renameProject(projectId, name);
          onRenamed(updated.name);
        }}
      />
    </header>
  );
}
