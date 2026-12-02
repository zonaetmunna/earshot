/** Small number helpers. Empty input gives `null`, never NaN. */

export function mean(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

/** Nearest-rank percentile (p in 0..100). p90 of 10 values is the 9th smallest. */
export function percentile(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null;
  if (p < 0 || p > 100) throw new Error(`percentile: p must be 0..100, got ${p}`);
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[rank - 1]!;
}

/** a / b, or `fallback` when b is 0. */
export function ratio(a: number, b: number, fallback: number): number;
export function ratio(a: number, b: number, fallback: null): number | null;
export function ratio(a: number, b: number, fallback: number | null): number | null {
  return b === 0 ? fallback : a / b;
}
