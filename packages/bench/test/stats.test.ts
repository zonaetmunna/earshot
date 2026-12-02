import { describe, expect, it } from 'vitest';
import { mean, percentile, ratio } from '../src/stats.ts';

describe('stats', () => {
  it('mean', () => {
    expect(mean([])).toBeNull();
    expect(mean([2, 4, 9])).toBe(5);
  });

  it('nearest-rank percentile', () => {
    expect(percentile([], 90)).toBeNull();
    expect(percentile([7], 90)).toBe(7);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 90)).toBe(9);
    expect(percentile([10, 1, 5], 50)).toBe(5);
    expect(percentile([3, 1, 2], 0)).toBe(1);
    expect(percentile([3, 1, 2], 100)).toBe(3);
    expect(() => percentile([1], 101)).toThrow(/0..100/);
  });

  it('ratio with a fallback for 0', () => {
    expect(ratio(1, 4, 0)).toBe(0.25);
    expect(ratio(1, 0, 0)).toBe(0);
    expect(ratio(1, 0, null)).toBeNull();
  });
});
