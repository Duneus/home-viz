import { Download } from 'lucide-react';
import { useRef, useState } from 'react';
import { getProject } from '../api/endpoints';
import { Menu, type MenuItem } from '../ui/Menu';
import { showToast } from '../ui/toastStore';
import { EXPORT3D_SCALES, getExport3dScale, setExport3dScale } from '../view3d/export3d';
import { useOptionalAppStoreApi } from '../view3d/useOptionalStore';
import { EXPORT_ITEMS } from './exportItems';

export interface ExportMenuProps {
  /** The project's display name for file names; looked up from the server when the header does not pass it. */
  projectName?: string;
}

/** Header "Export" menu rendering `EXPORT_ITEMS` (R-63..R-66) plus the 3D picture size (R-64). */
export function ExportMenu({ projectName }: ExportMenuProps) {
  const store = useOptionalAppStoreApi();
  const [scale, setScale] = useState(getExport3dScale);
  const fetchedName = useRef<string | null>(null);
  if (!store) return null;

  const nameOf = async (): Promise<string> => {
    if (projectName) return projectName;
    if (fetchedName.current === null) {
      try {
        fetchedName.current = (await getProject(store.getState().projectId)).project.name;
      } catch {
        fetchedName.current = 'project';
      }
    }
    return fetchedName.current;
  };

  const state = store.getState();
  const items: MenuItem[] = EXPORT_ITEMS.map((item) => {
    const availability = item.available(state);
    return {
      label: availability.enabled || !availability.reason ? item.label : `${item.label} (${availability.reason})`,
      disabled: !availability.enabled,
      onSelect: () => {
        void (async () => item.run({ store, projectName: await nameOf() }))().catch((e: unknown) =>
          showToast({ message: `Export failed: ${e instanceof Error ? e.message : String(e)}`, kind: 'error' }),
        );
      },
    };
  });
  items.push({
    label: `3D picture size: ${scale}x (click to change)`,
    separatorBefore: true,
    onSelect: () => {
      const next = EXPORT3D_SCALES[(EXPORT3D_SCALES.indexOf(scale) + 1) % EXPORT3D_SCALES.length] ?? 1;
      setExport3dScale(next);
      setScale(next);
    },
  });

  return (
    <Menu label="Export" items={items} testId="export-menu" align="end">
      <Download size={16} aria-hidden="true" />
      Export
    </Menu>
  );
}
