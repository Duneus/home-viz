import { type KeyboardEvent, useEffect, useId, useState } from 'react';
import styles from './ParsedField.module.css';

export interface ParsedFieldProps {
  /** Committed value. Changing it from outside discards any draft being typed. */
  value: number;
  /** Text -> number, or null when the text is not a valid number for this field. */
  parse: (text: string) => number | null;
  /** Number -> display text. */
  format: (n: number) => string;
  min?: number;
  max?: number;
  /** Called only with a valid, in-range value that differs from `value`. */
  onCommit: (value: number) => void;
  /** Arrow Up/Down step (Shift = x10). Omit to disable stepping. */
  step?: number;
  /** Suffix shown inside the field, e.g. "cm". */
  unit?: string;
  /** Accessible name (required: fields live in dense inspectors without visible labels). */
  label: string;
  /** Message for text that does not parse. */
  parseError: string;
  id?: string;
  disabled?: boolean;
  placeholder?: string;
  title?: string;
  className?: string;
  testId?: string;
}

type Check = { ok: true; value: number } | { ok: false; reason: string };

function check(text: string, p: Pick<ParsedFieldProps, 'parse' | 'min' | 'max' | 'parseError'>): Check {
  const n = p.parse(text);
  if (n === null || !Number.isFinite(n)) return { ok: false, reason: p.parseError };
  if (p.min !== undefined && n < p.min) return { ok: false, reason: `Must be at least ${p.min}` };
  if (p.max !== undefined && n > p.max) return { ok: false, reason: `Must be at most ${p.max}` };
  return { ok: true, value: n };
}

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/**
 * Text field with commit-on-valid semantics (R-29): invalid text gets a red outline and is never committed;
 * Enter or blur commits valid text; Esc reverts to the committed value; arrow keys step.
 * `NumberField` and `LengthField` are thin wrappers that supply the parser.
 */
export function ParsedField(props: ParsedFieldProps) {
  const { value, parse, format, min, max, onCommit, step, unit, label, parseError } = props;
  const [draft, setDraft] = useState<string | null>(null);
  const errorId = useId();

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new committed value always resets the draft
  useEffect(() => setDraft(null), [value]);

  const result = draft === null ? null : check(draft, { parse, min, max, parseError });
  const invalid = result !== null && !result.ok;
  const shown = draft ?? format(value);

  const commit = (): boolean => {
    if (draft === null) return true;
    const r = check(draft, { parse, min, max, parseError });
    if (!r.ok) return false;
    setDraft(null);
    if (r.value !== value) onCommit(r.value);
    return true;
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (commit()) e.currentTarget.select();
    } else if (e.key === 'Escape') {
      if (draft !== null) {
        e.preventDefault(); // revert only; a surrounding dialog must not close on this Esc
        e.stopPropagation();
        setDraft(null);
        e.currentTarget.select();
      } else {
        e.currentTarget.blur();
      }
    } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && step !== undefined) {
      e.preventDefault();
      const base = result?.ok ? result.value : value;
      const delta = step * (e.shiftKey ? 10 : 1) * (e.key === 'ArrowUp' ? 1 : -1);
      let next = round6(base + delta);
      if (min !== undefined) next = Math.max(min, next);
      if (max !== undefined) next = Math.min(max, next);
      setDraft(null);
      if (next !== value) onCommit(next);
    }
  };

  return (
    <span className={`${styles.field} ${invalid ? styles.invalid : ''} ${props.className ?? ''}`}>
      <input
        id={props.id}
        className={styles.input}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        spellCheck={false}
        value={shown}
        disabled={props.disabled}
        placeholder={props.placeholder}
        title={invalid ? result.reason : props.title}
        aria-label={label}
        aria-invalid={invalid || undefined}
        aria-errormessage={invalid ? errorId : undefined}
        data-testid={props.testId}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        // Valid text commits on blur; invalid text stays red and uncommitted so the problem remains visible.
        onBlur={commit}
        onKeyDown={onKeyDown}
      />
      {unit && (
        <span className={styles.unit} aria-hidden="true">
          {unit}
        </span>
      )}
      {invalid && (
        <span id={errorId} className="visually-hidden" role="alert">
          {result.reason}
        </span>
      )}
    </span>
  );
}
