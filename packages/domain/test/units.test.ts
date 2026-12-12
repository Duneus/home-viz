import { describe, expect, it } from 'vitest';
import { formatCm, formatM, parseLengthCm } from '../src';

describe('parseLengthCm', () => {
  it.each([
    ['160', 160],
    ['160cm', 160],
    ['160 cm', 160],
    ['1.6m', 160],
    ['1,6 m', 160],
    [' 2 M ', 200],
    ['0.5', 0.5],
    ['.5m', 50],
    ['12,5', 12.5],
  ])('parses %j as %d cm', (input, expected) => {
    expect(parseLengthCm(input)).toBeCloseTo(expected, 9);
  });

  it.each(['', 'abc', '1.2.3', '1,2,3', '-5', '5 km', 'm', '1e3', '1.6 mm'])('rejects %j', (input) => {
    expect(parseLengthCm(input)).toBeNull();
  });
});

describe('formatting', () => {
  it('formats centimetres', () => {
    expect(formatCm(160)).toBe('160');
    expect(formatCm(160.44, 1)).toBe('160.4');
    expect(formatCm(160.5)).toBe('161');
  });

  it('formats metres', () => {
    expect(formatM(160)).toBe('1.60 m');
    expect(formatM(5)).toBe('0.05 m');
  });
});
