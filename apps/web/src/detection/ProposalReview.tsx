import type { DetectionSuggestion, FailureReason } from '@hvm/detection';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useAppStore, useAppStoreApi } from '../store/store';
import { Button } from '../ui/Button';
import { ChevronDown, ChevronUp } from '../ui/icons';
import styles from './Detection.module.css';
import { countProposal, isProposalVisible } from './proposal';
import { drawManually, openDetectionDialog, raiseSensitivityAndRerun } from './review';
import { acceptProposal, discardProposal, showProposalAnyway } from './session';
import { usePlanDock } from './usePlanDock';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const FAILURE_TEXT: Record<FailureReason, string> = {
  'no-segments': 'No walls were found in this area.',
  'low-coverage': 'Most of the dark lines in this area did not look like walls.',
  density: 'There are far too many lines here to be walls, so this looks like noise or a photo.',
  crash: 'Detection crashed on this image.',
  timeout: 'Detection took longer than 30 seconds and was stopped.',
  'raster-unreadable': 'The plan image could not be read.',
};

interface SuggestionSpec {
  text: string;
  action?: { label: string; testId: string; run(): void };
}

/** The concrete next steps R-19 asks for, each with the button that does it. */
export function suggestionSpec(
  s: DetectionSuggestion,
  run: Record<'region' | 'colour' | 'sensitivity' | 'manual', () => void>,
): SuggestionSpec {
  switch (s) {
    case 'shrink-region':
      return {
        text: 'Choose a smaller region that holds only the floor plan, without legends or neighbouring drawings.',
        action: { label: 'Choose region', testId: 'suggest-region', run: run.region },
      };
    case 'pick-wall-colour':
      return {
        text: 'Pick the wall colour. Walls next to shaded areas of a similar tone are only found this way.',
        action: { label: 'Pick colour', testId: 'suggest-colour', run: run.colour },
      };
    case 'raise-sensitivity':
      return {
        text: 'Raise the sensitivity so fainter lines count as walls.',
        action: { label: 'Raise and re-run', testId: 'suggest-sensitivity', run: run.sensitivity },
      };
    case 'outline-not-closed':
      return { text: 'The outline is not closed. Check the red end points.' };
    case 'draw-manually':
      return {
        text: 'Draw the walls yourself. It is quick for a few rooms.',
        action: { label: 'Draw walls manually', testId: 'suggest-manual', run: run.manual },
      };
  }
}

/** R-17 / R-19: the review card of a proposal, or the explanation of a failed run. */
export function ProposalReview() {
  const [collapsed, setCollapsed] = useState(false);
  const store = useAppStoreApi();
  const dock = usePlanDock();
  const proposal = useAppStore((s) => s.proposal);
  const dialogOpen = useAppStore((s) => s.detectionUi.dialogOpen);
  const showMask = useAppStore((s) => s.detectionUi.showMask);
  if (!proposal || dialogOpen || !dock) return null;

  const { result } = proposal;
  const counts = countProposal(result);
  const failed = result.outcome === 'failed' && !proposal.shownAnyway;
  const toggleMask = (
    <label className={styles.check}>
      <input
        type="checkbox"
        data-testid="detect-show-mask"
        checked={showMask}
        disabled={proposal.maskPreview === null}
        onChange={(e) => store.getState().setDetectionUi({ showMask: e.target.checked })}
      />
      Show what the detector sees
    </label>
  );
  const run = {
    region: () => openDetectionDialog(store, 'detect-region'),
    colour: () => openDetectionDialog(store, 'eyedropper'),
    sensitivity: () => raiseSensitivityAndRerun(store),
    manual: () => drawManually(store),
  };

  if (failed) {
    const reason = result.failureReason ? FAILURE_TEXT[result.failureReason] : 'No walls could be found.';
    const rest = result.suggestions.filter((s) => s !== 'draw-manually');
    return createPortal(
      <section
        className={`${styles.card} ${styles.danger}`}
        style={{ order: 2 }}
        aria-label="Detection failed"
        data-testid="proposal-review"
        data-outcome="failed"
      >
        <div className={styles.header}>
          <h2 className={styles.title}>No walls found</h2>
          <span className={styles.badge} data-tone="failed">
            Failed
          </span>
        </div>
        <p className={styles.muted} data-testid="failure-reason">
          {reason}
        </p>
        {rest.length > 0 && (
          <ul className={styles.suggestions} data-testid="failure-suggestions">
            {rest.map((s) => {
              const spec = suggestionSpec(s, run);
              return (
                <li key={s}>
                  <span>{spec.text}</span>
                  {spec.action && (
                    <Button size="sm" data-testid={spec.action.testId} onClick={spec.action.run}>
                      {spec.action.label}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {toggleMask}
        <div className={styles.footer}>
          <Button variant="ghost" data-testid="proposal-discard" onClick={() => discardProposal(store)}>
            Dismiss
          </Button>
          {counts.walls > 0 && (
            <Button data-testid="proposal-show-anyway" onClick={() => showProposalAnyway(store)}>
              Show anyway
            </Button>
          )}
          <Button variant="primary" data-testid="draw-manually" onClick={run.manual}>
            Draw walls manually
          </Button>
        </div>
      </section>,
      dock,
    );
  }

  const partial = result.outcome !== 'good';
  const nothingNew = counts.walls === 0;
  return createPortal(
    <section
      className={styles.card}
      style={{ order: 2 }}
      aria-label="Review detected walls"
      data-testid="proposal-review"
      data-outcome={result.outcome}
    >
      <div className={styles.header}>
        <h2 className={styles.title}>Review detected walls</h2>
        <Button
          variant="ghost"
          size="sm"
          aria-label={collapsed ? 'Show details' : 'Hide details'}
          aria-expanded={!collapsed}
          data-testid="proposal-collapse"
          onClick={() => setCollapsed(!collapsed)}
        >
          {collapsed ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronUp size={16} aria-hidden="true" />}
        </Button>
        <span className={styles.badge} data-tone={result.outcome} data-testid="proposal-outcome">
          {result.outcome === 'good' ? 'Good' : result.outcome === 'partial' ? 'Partial' : 'Failed'}
        </span>
      </div>
      {!collapsed && (
        <>
          {nothingNew ? (
            <p className={styles.muted} data-testid="proposal-empty">
              Everything detected is already drawn.
            </p>
          ) : (
            <ul className={styles.stats} data-testid="proposal-stats">
              <li>
                <strong>{plural(counts.walls, 'wall', 'walls')}</strong>
                {counts.openings > 0 && ` and ${plural(counts.openings, 'possible opening', 'possible openings')}`}
              </li>
              {counts.lowConfidence > 0 && (
                <li data-testid="proposal-low">
                  {plural(counts.lowConfidence, 'wall', 'walls')} not certain (orange, dashed)
                </li>
              )}
              {counts.danglingEnds > 0 && (
                <li data-testid="proposal-dangling">
                  {plural(counts.danglingEnds, 'loose end', 'loose ends')} (red dots)
                </li>
              )}
            </ul>
          )}
          {result.outcome === 'failed' && (
            <p className={styles.note}>The detector did not trust this result. Check every wall before accepting.</p>
          )}
          {partial && result.outcome !== 'failed' && (
            <p className={styles.note} data-testid="proposal-partial-note">
              The outline is not closed. Check the red end points.
            </p>
          )}
          {toggleMask}
          <details className={styles.advanced} data-testid="proposal-legend">
            <summary>Legend</summary>
            <ul className={styles.legend} aria-label="Legend">
              <li>
                <span className={`${styles.key} ${styles.keyWall}`} />
                Wall
              </li>
              <li>
                <span className={`${styles.key} ${styles.keyLow}`} />
                Not certain
              </li>
              <li>
                <span className={`${styles.key} ${styles.keyEnd}`} />
                Loose end
              </li>
              <li>
                <span className={`${styles.key} ${styles.keyOpening}`} />
                Possible opening
              </li>
            </ul>
          </details>
        </>
      )}
      <div className={styles.footer}>
        <Button variant="ghost" data-testid="proposal-discard" onClick={() => discardProposal(store)}>
          Discard
        </Button>
        <Button data-testid="proposal-rerun" onClick={() => openDetectionDialog(store)}>
          Re-run…
        </Button>
        <Button
          variant="primary"
          data-testid="proposal-accept"
          disabled={nothingNew || !isProposalVisible(proposal)}
          onClick={() => acceptProposal(store)}
        >
          {nothingNew ? 'Accept' : `Accept ${plural(counts.walls, 'wall', 'walls')}`}
        </Button>
      </div>
    </section>,
    dock,
  );
}
