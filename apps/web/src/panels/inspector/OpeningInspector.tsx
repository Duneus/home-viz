import {
  type Id,
  MIN_OPENING_WIDTH_CM,
  OPENING_HEIGHT_RANGE,
  OPENING_SILL_RANGE,
  type Opening,
  type OpeningType,
  updateOpening,
} from '@hvm/domain';
import { useMemo } from 'react';
import { ACTIONS } from '../../editor/actions/registry';
import { dismissOpenings, runStructureOp, setOpeningType } from '../../editor/actions/structure';
import { selectRenderDoc } from '../../store/selectors';
import { type AppStoreApi, useAppStore, useAppStoreApi } from '../../store/store';
import { Button } from '../../ui/Button';
import { Trash2 } from '../../ui/icons';
import { LengthField } from '../../ui/LengthField';
import { Row } from './parts';
import styles from './StructureInspector.module.css';

const EMPTY: readonly Id[] = [];
const TYPES: readonly { type: OpeningType; text: string }[] = [
  { type: 'door', text: 'Door' },
  { type: 'window', text: 'Window' },
  { type: 'passage', text: 'Passage' },
];

/** Edits one opening field; tells the user when the wall limited the value (R-24: the opening shrinks to fit). */
function editOpening(
  store: AppStoreApi,
  id: Id,
  patch: Partial<Pick<Opening, 'offsetCm' | 'widthCm' | 'heightCm' | 'sillCm'>>,
  label: string,
): void {
  const done = runStructureOp(store, label, (d) => updateOpening(d, id, patch));
  if (!done) return;
  const after = store.getState().doc.openings[id];
  if (after && patch.widthCm !== undefined && Math.abs(after.widthCm - patch.widthCm) > 0.05) {
    store
      .getState()
      .pushToast({ kind: 'info', text: `The wall limits this opening to ${Math.round(after.widthCm)} cm.` });
  }
}

/**
 * Properties of the selected opening(s) (R-24, R-29). A suggested opening (R-21) is confirmed by choosing its type and
 * dismissed with Delete; confirming or changing the type also sets the height and sill of that type.
 */
export function OpeningInspector() {
  const store = useAppStoreApi();
  const ids = useAppStore((s) => (s.selection.kind === 'structure' ? s.selection.openingIds : EMPTY));
  const openings = useAppStore((s) => selectRenderDoc(s).openings);
  const selected = useMemo(() => ids.flatMap((id) => (openings[id] ? [openings[id]] : [])), [ids, openings]);
  const only = selected.length === 1 ? selected[0] : undefined;
  if (selected.length === 0) return null;

  const openingIds = selected.map((o) => o.id);
  const anySuggested = selected.some((o) => o.status === 'suggested');
  const types = new Set(selected.map((o) => o.type));
  const currentType = types.size === 1 ? (selected[0]?.type ?? null) : null;

  return (
    <div className={styles.group} data-testid="opening-inspector">
      <h3 className={styles.heading}>
        {only ? (only.status === 'suggested' ? 'Suggested opening' : 'Opening') : `${selected.length} openings`}
      </h3>

      {anySuggested ? (
        <div className={styles.callout} data-testid="suggestion-callout">
          <span className={styles.caption}>
            {only
              ? 'Found in a gap of the wall. It stays solid in 3D until you confirm it. Pick what it is:'
              : 'Pick what they are to confirm them:'}
          </span>
          <div className={styles.buttons}>
            {TYPES.map(({ type, text }) => (
              <Button
                key={type}
                size="sm"
                variant={only?.guessedType === type ? 'primary' : 'secondary'}
                onClick={() => setOpeningType(store, openingIds, type, { confirm: true })}
                data-testid={`confirm-${type}`}
                title={only?.guessedType === type ? 'Detection guesses this one' : undefined}
              >
                {text}
              </Button>
            ))}
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                dismissOpenings(
                  store,
                  selected.filter((o) => o.status === 'suggested').map((o) => o.id),
                )
              }
              data-testid="dismiss-opening"
            >
              Dismiss
            </Button>
          </div>
        </div>
      ) : (
        <Row label="Type" mixed={currentType === null}>
          <select
            className={styles.select}
            aria-label="Opening type"
            data-testid="opening-type"
            value={currentType ?? ''}
            onChange={(e) => setOpeningType(store, openingIds, e.target.value as OpeningType, { confirm: false })}
          >
            {currentType === null && (
              <option value="" disabled>
                Mixed
              </option>
            )}
            {TYPES.map(({ type, text }) => (
              <option key={type} value={type}>
                {text}
              </option>
            ))}
          </select>
        </Row>
      )}

      {only && (
        <>
          <Row label="Width">
            <LengthField
              label="Opening width"
              value={only.widthCm}
              min={MIN_OPENING_WIDTH_CM}
              max={100_000}
              testId="opening-width"
              onCommit={(v) => editOpening(store, only.id, { widthCm: v }, 'Set opening width')}
            />
          </Row>
          <Row label="Height">
            <LengthField
              label="Opening height"
              value={only.heightCm}
              min={OPENING_HEIGHT_RANGE[0]}
              max={OPENING_HEIGHT_RANGE[1]}
              testId="opening-height"
              onCommit={(v) => editOpening(store, only.id, { heightCm: v }, 'Set opening height')}
            />
          </Row>
          {only.type === 'window' && (
            <Row label="Sill">
              <LengthField
                label="Window sill height"
                value={only.sillCm}
                min={OPENING_SILL_RANGE[0]}
                max={OPENING_SILL_RANGE[1]}
                testId="opening-sill"
                onCommit={(v) => editOpening(store, only.id, { sillCm: v }, 'Set window sill')}
              />
            </Row>
          )}
          <Row label="Position">
            <LengthField
              label="Distance from the wall start to the opening centre"
              value={only.offsetCm}
              min={0}
              max={100_000}
              testId="opening-offset"
              title="Distance from the start of the wall to the centre of the opening"
              onCommit={(v) => editOpening(store, only.id, { offsetCm: v }, 'Move opening')}
            />
          </Row>
          {only.type === 'door' && (
            <>
              <p className={styles.caption}>
                Opens to the {only.swing}, hinged at the wall {only.hinge}.
              </p>
              <div className={styles.buttons}>
                <Button size="sm" onClick={() => ACTIONS.flipSwing.run({ store })} data-testid="flip-swing">
                  Flip swing (X)
                </Button>
                <Button size="sm" onClick={() => ACTIONS.flipHinge.run({ store })} data-testid="flip-hinge">
                  Flip hinge (Shift+X)
                </Button>
              </div>
            </>
          )}
        </>
      )}

      {!anySuggested && (
        <div className={styles.buttons}>
          <Button
            size="sm"
            variant="danger"
            icon={<Trash2 size={14} aria-hidden="true" />}
            onClick={() => ACTIONS.deleteSelection.run({ store })}
            data-testid="delete-opening"
          >
            Delete
          </Button>
        </div>
      )}
    </div>
  );
}
