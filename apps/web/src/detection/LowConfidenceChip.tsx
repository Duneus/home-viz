import { useEffect, useState } from 'react';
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
 * What is left to review in Plan setup: "Confirm all suggestions" for the suggested openings (R-21, final review) and
 * the "Review N low-confidence walls" stepper (R-17). They show whenever the project has such leftovers, also when it
 * is opened later, and stay out of the way while a proposal or the dialog is up. The stepper's close button hides it
 * until the next Accept.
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
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    if (reviewIndex === -1) setHidden(false); // a fresh Accept starts a new review
  }, [reviewIndex]);
  if (!dock || busy || !setup) return null;

  const showSuggestions = suggestions > 0;
  const showReview = !hidden && lowCount > 0;
  if (!showSuggestions && !showReview) return null;
  const position = reviewIndex !== null && reviewIndex >= 0 ? Math.min(reviewIndex, lowCount - 1) + 1 : null;

  return createPortal(
    <>
      {showSuggestions && (
        <div className={styles.card} style={{ order: 3 }} data-testid="suggestions-bar">
          <div className={styles.bar2}>
            <span
              className={styles.barLabel}
              title="Dashed amber gaps are doors, windows or open passages the detector guessed. Click one to choose its type."
            >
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
              onClick={() => {
                setHidden(true);
                store.getState().setDetectionUi({ reviewIndex: null });
              }}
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
