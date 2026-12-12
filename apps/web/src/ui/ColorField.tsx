import type { HexColor } from '@hvm/domain';
import { useEffect, useId, useRef, useState } from 'react';
import styles from './ColorField.module.css';

/** The 12 preset colours of R-32. */
export const COLOR_PRESETS: readonly { name: string; hex: HexColor }[] = [
  { name: 'Linen', hex: '#f2efe9' },
  { name: 'Light grey', hex: '#c9ccd1' },
  { name: 'Slate', hex: '#5a6068' },
  { name: 'Charcoal', hex: '#2b2d31' },
  { name: 'Oak', hex: '#c8a276' },
  { name: 'Walnut', hex: '#7a5238' },
  { name: 'Terracotta', hex: '#c4684a' },
  { name: 'Mustard', hex: '#d8a93d' },
  { name: 'Sage', hex: '#8fae8b' },
  { name: 'Teal', hex: '#3f8f8f' },
  { name: 'Denim', hex: '#4a78a8' },
  { name: 'Rose', hex: '#c98a9a' },
];

const HEX_RE = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

/** '#ABC' | 'abc' | '#aabbcc' -> '#aabbcc' (lower case, 6 digits); anything else -> null. */
export function normalizeHex(input: string): HexColor | null {
  const m = HEX_RE.exec(input.trim());
  const digits = m?.[1]?.toLowerCase();
  if (!digits) return null;
  const full = digits.length === 3 ? [...digits].flatMap((c) => [c, c]).join('') : digits;
  return `#${full}`;
}

export interface ColorFieldProps {
  value: HexColor;
  /** Called with a lower-case `#rrggbb`, once per committed choice (a preset, a finished picker drag, valid hex). */
  onChange: (hex: HexColor) => void;
  /** Accessible name of the whole group, e.g. "Item colour". */
  label: string;
  disabled?: boolean;
  testId?: string;
}

/** Colour picker: 12 presets, the native picker and a hex field. Invalid hex gets a red outline and is not committed. */
export function ColorField({ value, onChange, label, disabled, testId }: ColorFieldProps) {
  const [hexDraft, setHexDraft] = useState<string | null>(null);
  const [live, setLive] = useState<HexColor | null>(null);
  const pickerRef = useRef<HTMLInputElement>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const hexId = useId();

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new committed value discards drafts and previews
  useEffect(() => {
    setHexDraft(null);
    setLive(null);
  }, [value]);

  // The native picker fires `input` continuously while dragging; commit only on its `change` (picker closed).
  useEffect(() => {
    const el = pickerRef.current;
    if (!el) return;
    const onNativeChange = () => {
      const hex = normalizeHex(el.value);
      if (hex && hex !== value) onChangeRef.current(hex);
      else setLive(null);
    };
    el.addEventListener('change', onNativeChange);
    return () => el.removeEventListener('change', onNativeChange);
  }, [value]);

  const hexValid = hexDraft === null || normalizeHex(hexDraft) !== null;
  const commitHex = () => {
    if (hexDraft === null) return;
    const hex = normalizeHex(hexDraft);
    if (!hex) return; // stays red, uncommitted
    setHexDraft(null);
    if (hex !== value) onChangeRef.current(hex);
  };
  const shown = live ?? value;

  return (
    <fieldset className={styles.group} disabled={disabled} data-testid={testId}>
      <legend className="visually-hidden">{label}</legend>
      <div className={styles.swatches}>
        {COLOR_PRESETS.map((p) => (
          <button
            key={p.hex}
            type="button"
            className={`${styles.swatch} ${p.hex === value ? styles.selected : ''}`}
            style={{ background: p.hex }}
            title={p.name}
            aria-label={p.name}
            aria-pressed={p.hex === value}
            onClick={() => p.hex !== value && onChange(p.hex)}
          />
        ))}
      </div>
      <div className={styles.custom}>
        <input
          ref={pickerRef}
          type="color"
          className={styles.picker}
          value={shown}
          aria-label={`${label}: pick a custom colour`}
          onInput={(e) => setLive(normalizeHex(e.currentTarget.value))}
          onChange={() => {}}
        />
        <label htmlFor={hexId} className="visually-hidden">
          {label} as hex
        </label>
        <input
          id={hexId}
          type="text"
          className={`${styles.hex} ${hexValid ? '' : styles.invalid}`}
          value={hexDraft ?? shown}
          maxLength={7}
          spellCheck={false}
          autoComplete="off"
          aria-invalid={hexValid ? undefined : true}
          title={hexValid ? undefined : 'Enter a colour like #c8a276'}
          onChange={(e) => setHexDraft(e.target.value)}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={commitHex}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitHex();
            } else if (e.key === 'Escape' && hexDraft !== null) {
              e.preventDefault();
              e.stopPropagation();
              setHexDraft(null);
            }
          }}
        />
      </div>
    </fieldset>
  );
}
