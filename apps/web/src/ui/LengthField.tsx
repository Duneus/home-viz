import { parseLengthCm } from '@hvm/domain';
import { ParsedField, type ParsedFieldProps } from './ParsedField';

export interface LengthFieldProps extends Omit<ParsedFieldProps, 'parse' | 'format' | 'parseError' | 'unit' | 'step'> {
  /** `value`, `min`, `max` and `onCommit` are all in centimetres. */
  /** Digits kept in the display (trailing zeros are dropped). Default 1. */
  decimals?: number;
  /** Allow a leading minus (coordinates). Sizes and lengths leave this off. */
  allowNegative?: boolean;
  /** Arrow-key step in cm. Default 1. */
  step?: number;
}

/**
 * A length in centimetres (R-29). Typing "160" or "160cm" means 160 cm and "1.6m" or "1,6 m" means 160 cm; the
 * field always shows centimetres once committed. Everything else is invalid.
 */
export function LengthField({ decimals = 1, allowNegative = false, step = 1, ...rest }: LengthFieldProps) {
  const parse = (text: string): number | null => {
    const t = text.trim();
    if (allowNegative && t.startsWith('-')) {
      const n = parseLengthCm(t.slice(1));
      return n === null ? null : -n;
    }
    return parseLengthCm(t);
  };
  const format = (cm: number) => String(Number(cm.toFixed(decimals)));
  return (
    <ParsedField
      {...rest}
      parse={parse}
      format={format}
      step={step}
      unit="cm"
      title={rest.title ?? 'Type a length: 160, 160cm or 1.6m'}
      parseError="Enter a length like 160, 160cm or 1.6m"
    />
  );
}
