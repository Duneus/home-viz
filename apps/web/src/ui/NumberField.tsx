import { ParsedField, type ParsedFieldProps } from './ParsedField';

export interface NumberFieldProps extends Omit<ParsedFieldProps, 'parse' | 'format' | 'parseError' | 'unit' | 'step'> {
  /** Digits kept in the display (trailing zeros are dropped). Default 2. */
  decimals?: number;
  /** Reject fractions ("Whole numbers only"). */
  integer?: boolean;
  step?: number;
  /** Suffix such as "deg" or "%". */
  unit?: string;
}

const PLAIN_NUMBER = /^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/;

/** A plain number (angles, ratios, counts). Accepts "," as the decimal mark. Lengths use `LengthField`. */
export function NumberField({ decimals = 2, integer = false, step, unit, ...rest }: NumberFieldProps) {
  const parse = (text: string): number | null => {
    const t = text.trim();
    if (!PLAIN_NUMBER.test(t)) return null;
    const n = Number(t.replace(',', '.'));
    if (!Number.isFinite(n)) return null;
    return integer && !Number.isInteger(n) ? null : n;
  };
  const format = (n: number) => String(Number(n.toFixed(integer ? 0 : decimals)));
  return (
    <ParsedField
      {...rest}
      parse={parse}
      format={format}
      step={step}
      unit={unit}
      parseError={integer ? 'Enter a whole number' : 'Enter a number'}
    />
  );
}
