import { runAction } from '../editor/actions/run';
import type { ActionId } from '../editor/actions/types';
import { availabilityInput } from '../editor/availability';
import { Link } from '../router';
import { selectActivePlacements } from '../store/selectors';
import { useAppStore, useAppStoreApi } from '../store/store';
import { Button } from '../ui/Button';
import { CircleAlert, Info } from '../ui/icons';
import styles from './Banners.module.css';

export interface BannerFacts {
  deleted: boolean;
  hasPlan: boolean;
  calibrated: boolean;
  step: 'setup' | 'furnish';
  wallCount: number;
  layoutEmpty: boolean;
}

export interface BannerSpec {
  id: 'deleted' | 'set-scale' | 'no-walls' | 'furnish-no-walls' | 'empty-layout';
  tone: 'info' | 'warning' | 'danger';
  text: string;
  action?: { label: string; action: ActionId } | { label: string; to: string };
  /** A quieter second button (e.g. "Replace plan" while the scale is not set). */
  secondary?: { label: string; action: ActionId };
}

/** The guidance and error banners of plan §5.4/§5.5 and R-14/R-27, in display order. Pure. */
export function bannersFor(f: BannerFacts): BannerSpec[] {
  const banners: BannerSpec[] = [];
  if (f.deleted) {
    banners.push({
      id: 'deleted',
      tone: 'danger',
      text: 'This project no longer exists. Your latest changes cannot be saved.',
      action: { label: 'Back to projects', to: '/' },
    });
  }
  if (f.hasPlan && !f.calibrated) {
    banners.push({
      id: 'set-scale',
      tone: 'warning',
      text: 'Set the scale: click Calibrate and measure a known length.',
      action: { label: 'Calibrate', action: 'toolCalibrate' },
      secondary: { label: 'Wrong plan? Replace it', action: 'importPlan' },
    });
  }
  if (f.step === 'setup' && f.hasPlan && f.calibrated && f.wallCount === 0) {
    banners.push({
      id: 'no-walls',
      tone: 'info',
      text: 'Detect walls automatically or draw them (W).',
      action: { label: 'Detect walls', action: 'detectWalls' },
    });
  }
  if (f.step === 'furnish') {
    if (f.wallCount === 0) {
      banners.push({ id: 'furnish-no-walls', tone: 'info', text: 'No walls yet — wall warnings disabled.' });
    }
    if (f.layoutEmpty) {
      banners.push({ id: 'empty-layout', tone: 'info', text: 'Drag items from the left panel onto the plan.' });
    }
  }
  return banners;
}

export function Banners() {
  const store = useAppStoreApi();
  const input = useAppStore(availabilityInput);
  const deleted = useAppStore((s) => s.save.fatal === 'not-found');
  const placementCount = useAppStore((s) => selectActivePlacements(s).length);
  const banners = bannersFor({
    deleted,
    hasPlan: input.hasPlan,
    calibrated: input.calibration !== null,
    step: input.step,
    wallCount: input.wallCount,
    layoutEmpty: placementCount === 0,
  });
  if (banners.length === 0) return null;
  return (
    <div className={styles.banners}>
      {banners.map((b) => {
        const Icon = b.tone === 'info' ? Info : CircleAlert;
        return (
          <div
            key={b.id}
            className={`${styles.banner} ${styles[b.tone]}`}
            role={b.tone === 'danger' ? 'alert' : 'status'}
            data-testid={`banner-${b.id}`}
          >
            <Icon size={16} aria-hidden="true" className={styles.icon} />
            <span className={styles.text}>{b.text}</span>
            {b.action && 'to' in b.action && (
              <Link to={b.action.to} className={styles.link}>
                {b.action.label}
              </Link>
            )}
            {b.secondary && (
              <Button
                size="sm"
                variant="ghost"
                data-testid="banner-secondary"
                onClick={() => runAction(store, (b.secondary as { action: ActionId }).action)}
              >
                {b.secondary.label}
              </Button>
            )}
            {b.action && 'action' in b.action && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => runAction(store, (b.action as { action: ActionId }).action)}
              >
                {b.action.label}
              </Button>
            )}
          </div>
        );
      })}
    </div>
  );
}
