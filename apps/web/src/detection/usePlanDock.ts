import { useEffect, useState } from 'react';
import { useAppStore } from '../store/store';
import styles from './Detection.module.css';

/**
 * The element the detection cards are portalled into: a stack at the top left of the plan view, created inside the
 * plan view itself so the cards sit on the canvas in 2D and in split view. Null while no plan view is mounted (3D only).
 */
export function usePlanDock(): HTMLElement | null {
  const viewMode = useAppStore((s) => s.view.viewMode);
  const [dock, setDock] = useState<HTMLElement | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the plan view mounts and unmounts with the view mode
  useEffect(() => {
    const attach = (): boolean => {
      const host = document.querySelector<HTMLElement>('[data-testid="plan-view"]');
      if (!host) return false;
      let el = host.querySelector<HTMLElement>(':scope > [data-detection-dock]');
      if (!el) {
        el = document.createElement('div');
        el.dataset.detectionDock = '';
        el.className = styles.dock ?? '';
        host.appendChild(el);
      }
      setDock(el);
      return true;
    };
    if (attach()) return;
    // A workspace that is still mounting has no plan view yet (a project opened with suggestions waiting): look again
    // as the page changes instead of staying without a dock.
    setDock(null);
    const observer = new MutationObserver(() => {
      if (attach()) observer.disconnect();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [viewMode]);
  return dock;
}
