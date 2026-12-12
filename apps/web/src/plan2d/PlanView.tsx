import type { Id } from '@hvm/domain';
import { type DragEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { runAction } from '../editor/actions/run';
import { TOOLS } from '../editor/tools/registry';
import { useAppStore, useAppStoreApi } from '../store/store';
import { type PlanViewId, registerPlanHooks } from '../testing/planHooks';
import { Button } from '../ui/Button';
import { FileImage, Maximize2, Minus, Plus, Upload } from '../ui/icons';
import { showToast } from '../ui/Toast';
import { Tooltip } from '../ui/Tooltip';
import { PlanController, type TextRequest } from './controller';
import { handlePlanDrop } from './dropItem';
import styles from './PlanView.module.css';
import { dropPlanFile } from './planFileDrop';
import { registerPlanRasterLoader } from './raster/rasterClient';

// The plan view's module owns the raster decode (A§7.6): register it once, when the app loads this file.
registerPlanRasterLoader();

export interface PlanViewProps {
  /** Compare panes pass a layout override; the main view uses the active layout. */
  layoutId?: Id | null;
  /** Which test-hook view this is; the main view is 'plan'. */
  viewId?: PlanViewId;
}

const ZOOM_STEP = 1.25;

/**
 * Two stacked canvases (raster + scene) and a DOM overlay for the inline length entry, hints and the zoom buttons
 * (A§7.6). The imperative work lives in `PlanController`; this component only hosts it.
 */
export function PlanView({ layoutId, viewId = 'plan' }: PlanViewProps) {
  const store = useAppStoreApi();
  const rootRef = useRef<HTMLDivElement>(null);
  const rasterRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<HTMLCanvasElement>(null);
  const [controller, setController] = useState<PlanController | null>(null);
  const [textRequest, setTextRequest] = useState<(TextRequest & { left: number; top: number }) | null>(null);
  const [dropActive, setDropActive] = useState(false);

  useLayoutEffect(() => {
    const root = rootRef.current;
    const raster = rasterRef.current;
    const scene = sceneRef.current;
    if (!root || !raster || !scene) return;
    const c = new PlanController(store, { root, raster, scene }, layoutId, viewId === 'plan');
    c.onTextRequest = (req) => {
      const at = c.viewport().worldToScreen(req.anchor);
      setTextRequest({ ...req, left: at.x, top: at.y });
    };
    c.start();
    const unregister = registerPlanHooks(viewId, {
      worldToClient: (p) => c.clientOf(p),
      setCamera2D: (cam) => c.setCamera(cam),
    });
    setController(c);
    return () => {
      unregister();
      c.stop();
      setController(null);
    };
  }, [store, layoutId, viewId]);

  const hint = useAppStore((s) => (s.modifiers.space ? 'Drag to pan.' : TOOLS[s.tool].hint(s)));
  const empty = useAppStore((s) => s.plan === null && Object.keys(s.doc.walls).length === 0);

  const onDragOver = (e: DragEvent) => {
    e.preventDefault(); // allow the drop; the browser must never navigate to a dropped file
    setDropActive(e.dataTransfer.types.includes('Files'));
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDropActive(false);
    const file = e.dataTransfer.files[0];
    if (file) {
      if (!dropPlanFile(file)) showToast({ message: 'Importing a plan into this project is not available yet.' });
      return;
    }
    if (controller)
      handlePlanDrop(e.nativeEvent, { store, viewport: controller.viewport(), layoutId: layoutId ?? null });
  };

  const browse = () => runAction(store, 'importPlan');

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a drop target for files and items; the canvas is operated by pointer
    <div
      ref={rootRef}
      className={styles.root}
      data-testid={viewId === 'plan' ? 'plan-view' : `plan-view-${viewId}`}
      data-drop-active={dropActive || undefined}
      onDragOver={onDragOver}
      onDragLeave={() => setDropActive(false)}
      onDrop={onDrop}
    >
      <canvas ref={rasterRef} className={styles.canvas} />
      <canvas ref={sceneRef} className={`${styles.canvas} ${styles.scene}`} data-testid="plan-canvas" />

      {empty && (
        <div className={styles.emptyState} data-testid="plan-empty-state">
          <FileImage size={36} aria-hidden="true" className={styles.emptyIcon} />
          <h2>Drop a floor plan here</h2>
          <p>PNG, JPG, WebP or PDF. The plan stays on this computer.</p>
          <Button variant="primary" icon={<Upload size={16} aria-hidden="true" />} onClick={browse}>
            Browse…
          </Button>
        </div>
      )}

      {hint && (
        <div className={styles.hint} data-testid="plan-hint">
          {hint}
        </div>
      )}

      <fieldset className={styles.zoomControls} aria-label="Zoom">
        <Tooltip text="Zoom out" placement="top">
          <Button variant="ghost" size="sm" aria-label="Zoom out" onClick={() => controller?.zoomBy(1 / ZOOM_STEP)}>
            <Minus size={16} aria-hidden="true" />
          </Button>
        </Tooltip>
        <Tooltip text="Zoom in" placement="top">
          <Button variant="ghost" size="sm" aria-label="Zoom in" onClick={() => controller?.zoomBy(ZOOM_STEP)}>
            <Plus size={16} aria-hidden="true" />
          </Button>
        </Tooltip>
        <Tooltip text="Fit to view (F)" placement="top">
          <Button variant="ghost" size="sm" aria-label="Fit to view" onClick={() => controller?.fit()}>
            <Maximize2 size={16} aria-hidden="true" />
          </Button>
        </Tooltip>
      </fieldset>

      {textRequest && <InlineText request={textRequest} onClose={() => setTextRequest(null)} />}
    </div>
  );
}

/** The inline text/length entry of the tools (R-22, R-11): Enter commits, Esc or blur cancels. */
function InlineText({
  request,
  onClose,
}: {
  request: TextRequest & { left: number; top: number };
  onClose: () => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  return (
    <input
      ref={ref}
      className={styles.inlineText}
      style={{ left: request.left, top: request.top }}
      defaultValue={request.initial}
      aria-label="Enter a length"
      data-testid="plan-inline-text"
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          request.onCommit(e.currentTarget.value);
          onClose();
        } else if (e.key === 'Escape') onClose();
      }}
      onBlur={onClose}
    />
  );
}
