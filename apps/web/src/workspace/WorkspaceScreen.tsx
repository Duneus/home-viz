import type { Id } from '@hvm/domain';
import { useEffect, useState } from 'react';
import { CompareView } from '../compare/CompareView';
import { DetectionDialog } from '../detection/DetectionDialog';
import { LowConfidenceChip } from '../detection/LowConfidenceChip';
import { ProposalReview } from '../detection/ProposalReview';
import { useDetectionSubscriptions } from '../detection/useDetectionSubscriptions';
import { ShortcutOverlay } from '../editor/keyboard/ShortcutOverlay';
import { ImportPlanFlow } from '../import/ImportPlanFlow';
import { Inspector } from '../panels/inspector/Inspector';
import { ItemsPanel } from '../panels/items/ItemsPanel';
import { LibraryPanel } from '../panels/library/LibraryPanel';
import { Toolbar } from '../panels/toolbar/Toolbar';
import { WarningsPanel } from '../panels/warnings/WarningsPanel';
import { PlanView } from '../plan2d/PlanView';
import { navigate } from '../router';
import { AppStoreProvider, useAppStore } from '../store/store';
import { Button } from '../ui/Button';
import { CircleAlert, LoaderCircle } from '../ui/icons';
import { PageMessage } from '../ui/PageMessage';
import { ServerUnreachable } from '../ui/ServerUnreachable';
import { View3D } from '../view3d/View3D';
import { Banners } from './Banners';
import { Header } from './Header';
import { RecalibrateDialog } from './RecalibrateDialog';
import { SplitPane } from './SplitPane';
import { StatusBar } from './StatusBar';
import { ToastBridge } from './ToastBridge';
import { useProject } from './useProject';
import styles from './WorkspaceScreen.module.css';

export interface WorkspaceScreenProps {
  projectId: Id;
  /** `?compare=a,b` (A§7.12): two layout ids, or null. */
  compare: [Id, Id] | null;
}

/**
 * The workspace route (A§7.0): opens the project in the store core (`loadProject`/`closeProject`), shows the load
 * failures of plan §5.5 and §7 (server down, project gone), and otherwise the editor.
 */
export function WorkspaceScreen({ projectId, compare }: WorkspaceScreenProps) {
  const project = useProject(projectId);

  switch (project.status) {
    case 'loading':
      return (
        <main className={styles.loading} data-testid="workspace-loading" aria-busy="true">
          <LoaderCircle className={styles.spinner} size={28} aria-hidden="true" />
          Opening project…
        </main>
      );
    case 'unreachable':
      return <ServerUnreachable onRetry={project.retry} />;
    case 'not-found':
      return (
        <PageMessage
          icon={<CircleAlert size={32} aria-hidden="true" />}
          title="This project no longer exists"
          testId="workspace-not-found"
          actions={
            <Button variant="primary" onClick={() => void navigate('/')}>
              Back to projects
            </Button>
          }
        >
          It may have been deleted in another tab.
        </PageMessage>
      );
    case 'error':
      return (
        <PageMessage
          icon={<CircleAlert size={32} aria-hidden="true" />}
          title="This project could not be opened"
          tone="danger"
          alert
          testId="workspace-error"
          actions={
            <Button variant="primary" onClick={project.retry}>
              Retry
            </Button>
          }
        >
          {project.message}
        </PageMessage>
      );
    case 'ready':
      return (
        <AppStoreProvider store={project.store}>
          <Workspace projectId={projectId} initialName={project.name} compare={compare} />
        </AppStoreProvider>
      );
  }
}

function Workspace({
  projectId,
  initialName,
  compare,
}: {
  projectId: Id;
  initialName: string;
  compare: [Id, Id] | null;
}) {
  const [name, setName] = useState(initialName);
  const viewMode = useAppStore((s) => s.view.viewMode);
  useDetectionSubscriptions();

  useEffect(() => {
    document.title = `${name} - Home Viz Maker`;
  }, [name]);

  const plan = <PlanView />;
  const view3d = <View3D />;
  const canvas = compare ? (
    <CompareView layoutIds={compare} />
  ) : viewMode === 'split' ? (
    <SplitPane left={plan} right={view3d} />
  ) : viewMode === '3d' ? (
    view3d
  ) : (
    plan
  );

  return (
    <div className={styles.workspace} data-testid="workspace">
      <Header projectId={projectId} projectName={name} onRenamed={setName} />
      <div className={styles.body}>
        <Toolbar />
        <ItemsPanel />
        <LibraryPanel />
        <main className={styles.canvasColumn}>
          <Banners />
          <div className={styles.canvasArea}>{canvas}</div>
        </main>
        <div className={styles.rightColumn}>
          <Inspector />
          <WarningsPanel />
        </div>
      </div>
      <StatusBar />
      <DetectionDialog />
      <ProposalReview />
      <LowConfidenceChip />
      <ImportPlanFlow />
      <RecalibrateDialog />
      <ShortcutOverlay />
      <ToastBridge />
    </div>
  );
}
