import { createPortal } from 'react-dom';
import { confirmAllSuggestions, dismissAllSuggestions } from '../editor/actions/detection';
import { useAppStore, useAppStoreApi } from '../store/store';
import { Button } from '../ui/Button';
import { ChevronLeft, ChevronRight, X } from '../ui/icons';
import styles from './Detection.module.css';
import { lowConfidenceWalls } from './proposal';
import { stepLowConfidence } from './review';
import { usePlanDock } from './usePlanDock';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * What is left to review after Accept: "Confirm all suggestions" for the suggested openings (R-21, final review) and
 * the "Review N low-confidence walls" stepper (R-17). Both stay out of the way while a proposal or the dialog is up.
 */
export function LowConfidenceChip() {
  const store = useAppStoreApi();
  const dock = usePlanDock();
  const busy = useAppStore(
    (s) => s.proposal !== null || s.detectionUi.dialogOpen || s.detectionUi.status === 'running',
  );
  const setup = useAppStore((s) => s.view.step === 'setup');
  const suggestions = useAppStore((s) => Object.values(s.doc.openings).filter((o) => o.status === 'suggested').length);
  const reviewIndex = useAppStore((s) => s.detectionUi.reviewIndex);
  const lowCount = useAppStore((s) => lowConfidenceWalls(s.doc).length);
  if (!dock || busy || !setup) return null;

  // Only in the review that follows an Accept: a project opened later shows its dashed suggestions as plain plan.
  const showSuggestions = suggestions > 0 && reviewIndex !== null;
  const showReview = reviewIndex !== null && lowCount > 0;
  if (!showSuggestions && !showReview) return null;
  const position = reviewIndex !== null && reviewIndex >= 0 ? Math.min(reviewIndex, lowCount - 1) + 1 : null;

  return createPortal(
    <>
      {showSuggestions && (
        <div className={styles.card} style={{ order: 3 }} data-testid="suggestions-bar">
          <div className={styles.bar2}>
            <span className={`${styles.barLabel} ${styles.barFull}`}>
              {plural(suggestions, 'suggested opening', 'suggested openings')}
            </span>
            <Button
              size="sm"
              variant="primary"
              data-testid="confirm-all-suggestions"
              onClick={() => confirmAllSuggestions(store)}
            >
              Confirm all suggestions
            </Button>
            <Button
              size="sm"
              variant="ghost"
              data-testid="dismiss-all-suggestions"
              onClick={() => dismissAllSuggestions(store)}
            >
              Dismiss all
            </Button>
          </div>
          <p className={styles.muted} style={{ marginTop: 4 }}>
            Dashed amber gaps are doors, windows or open passages the detector guessed. Click one to choose its type.
          </p>
        </div>
      )}
      {showReview && (
        <div className={styles.card} style={{ order: 4 }} data-testid="lowconf-chip">
          <div className={styles.bar2}>
            <span className={styles.barLabel}>
              {position === null
                ? `Review ${plural(lowCount, 'low-confidence wall', 'low-confidence walls')}`
                : `Wall ${position} of ${lowCount} to review`}
            </span>
            <Button
              size="sm"
              aria-label="Previous wall"
              data-testid="lowconf-prev"
              onClick={() => stepLowConfidence(store, -1)}
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </Button>
            <Button
              size="sm"
              aria-label="Next wall"
              data-testid="lowconf-next"
              onClick={() => stepLowConfidence(store, 1)}
            >
              <ChevronRight size={16} aria-hidden="true" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              aria-label="Stop reviewing"
              data-testid="lowconf-close"
              onClick={() => store.getState().setDetectionUi({ reviewIndex: null })}
            >
              <X size={16} aria-hidden="true" />
            </Button>
          </div>
        </div>
      )}
    </>,
    dock,
  );
}
