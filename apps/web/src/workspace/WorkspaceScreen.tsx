import type { Id } from '@hvm/domain';
import { CompareView } from '../compare/CompareView';
import { DetectionDialog } from '../detection/DetectionDialog';
import { LowConfidenceChip } from '../detection/LowConfidenceChip';
import { ProposalReview } from '../detection/ProposalReview';
import { useDetectionSubscriptions } from '../detection/useDetectionSubscriptions';
import { ImportPlanFlow } from '../import/ImportPlanFlow';
import { Inspector } from '../panels/inspector/Inspector';
import { ItemsPanel } from '../panels/items/ItemsPanel';
import { LibraryPanel } from '../panels/library/LibraryPanel';
import { WarningsPanel } from '../panels/warnings/WarningsPanel';
import { PlanView } from '../plan2d/PlanView';
import { View3D } from '../view3d/View3D';
import { Header } from './Header';
import { RecalibrateDialog } from './RecalibrateDialog';
import { StatusBar } from './StatusBar';

export interface WorkspaceScreenProps {
  projectId: Id;
  /** `?compare=a,b` (A§7.12): two layout ids, or null. */
  compare: [Id, Id] | null;
}

/**
 * WP-10b owns this file and the layout. Scaffold: mounts every placeholder of A§7.0 so each later package only
 * fills its own files.
 */
export function WorkspaceScreen({ compare }: WorkspaceScreenProps) {
  useDetectionSubscriptions();
  return (
    <div data-testid="workspace">
      <Header />
      <ItemsPanel />
      <LibraryPanel />
      {compare ? <CompareView layoutIds={compare} /> : <PlanView />}
      <View3D />
      <Inspector />
      <WarningsPanel />
      <StatusBar />
      <DetectionDialog />
      <ProposalReview />
      <LowConfidenceChip />
      <ImportPlanFlow />
      <RecalibrateDialog />
    </div>
  );
}
