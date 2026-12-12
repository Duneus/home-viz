import { availabilityInput, stepAvailability } from '../editor/availability';
import { useAppStore, useAppStoreApi } from '../store/store';
import { Check } from '../ui/icons';
import { Tooltip } from '../ui/Tooltip';
import styles from './StepTabs.module.css';

type Step = 'setup' | 'furnish';

const TABS: readonly { step: Step; number: number; label: string }[] = [
  { step: 'setup', number: 1, label: 'Plan setup' },
  { step: 'furnish', number: 2, label: 'Furnish' },
];

/** "Plan imported, scale set, walls drawn": the checklist behind the Plan setup tab (plan §5.4). */
function SetupProgress() {
  const input = useAppStore(availabilityInput);
  const items = [
    { label: 'Plan', done: input.hasPlan },
    { label: 'Scale', done: input.calibration !== null },
    { label: 'Walls', done: input.wallCount > 0 },
  ];
  const summary = items.map((i) => `${i.label} ${i.done ? 'done' : 'to do'}`).join(', ');
  return (
    <Tooltip text={summary} placement="bottom">
      <span className={styles.progress} role="img" aria-label={summary} data-testid="setup-progress">
        {items.map((i) => (
          <span key={i.label} className={styles.mark} data-done={i.done || undefined}>
            {i.done && <Check size={9} strokeWidth={3.5} aria-hidden="true" />}
          </span>
        ))}
      </span>
    </Tooltip>
  );
}

/** "1 Plan setup" / "2 Furnish" (R-27). Furnish needs the scale (R-14) and says so in its tooltip while locked. */
export function StepTabs() {
  const store = useAppStoreApi();
  const step = useAppStore((s) => s.view.step);
  const input = useAppStore(availabilityInput);

  return (
    <div className={styles.tabs} role="tablist" aria-label="Workspace step">
      {TABS.map((tab) => {
        const availability = stepAvailability(input, tab.step);
        const selected = step === tab.step;
        return (
          <Tooltip key={tab.step} text={availability.enabled ? null : availability.reason} placement="bottom">
            <button
              type="button"
              role="tab"
              className={`${styles.tab} ${selected ? styles.selected : ''}`}
              aria-selected={selected}
              aria-disabled={!availability.enabled || undefined}
              data-testid={`step-${tab.step}`}
              onClick={() => {
                if (availability.enabled) store.getState().setStep(tab.step);
                else if (availability.reason) store.getState().pushToast({ kind: 'info', text: availability.reason });
              }}
            >
              <span className={styles.number}>{tab.number}</span>
              {tab.label}
              {tab.step === 'setup' && <SetupProgress />}
            </button>
          </Tooltip>
        );
      })}
    </div>
  );
}
