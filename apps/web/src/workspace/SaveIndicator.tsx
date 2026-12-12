import { type SaveState, useAppStore } from '../store/store';
import { Check, CircleAlert, LoaderCircle } from '../ui/icons';
import styles from './SaveIndicator.module.css';

/** R-02: `Saving…` / `Saved` / `Not saved — retrying`, plus the two terminal states. */
export function saveLabel(save: Pick<SaveState, 'status' | 'fatal'>): string {
  if (save.fatal === 'not-found') return 'Project deleted';
  switch (save.status) {
    case 'saving':
      return 'Saving…';
    case 'retrying':
      return 'Not saved — retrying';
    case 'error':
      return "Can't save";
    case 'saved':
      return 'Saved';
  }
}

export function SaveIndicator() {
  const status = useAppStore((s) => s.save.status);
  const fatal = useAppStore((s) => s.save.fatal);
  const tone = fatal || status === 'error' ? 'bad' : status === 'retrying' ? 'warn' : 'ok';
  return (
    <output className={styles.indicator} data-testid="save-indicator" data-status={fatal ?? status} data-tone={tone}>
      {status === 'saving' && !fatal ? (
        <LoaderCircle className={styles.spin} size={14} aria-hidden="true" />
      ) : tone === 'ok' ? (
        <Check size={14} aria-hidden="true" />
      ) : (
        <CircleAlert size={14} aria-hidden="true" />
      )}
      {saveLabel({ status, fatal })}
    </output>
  );
}
