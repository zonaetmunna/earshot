/**
 * Benchmark harness (owner: builder C).
 * Loads benchmark cases, runs the matrix (variants x models x repeats), matches findings
 * to seeded barriers, computes recall / precision / FP rate, writes evals/RESULTS.md.
 *
 * Stub: replace with the real implementation. Keep the exported names.
 */
import type { BenchmarkCase, BenchmarkResult, BenchmarkSummary } from '@earshot/core';

export function summarise(
  _cases: BenchmarkCase[],
  _results: BenchmarkResult[],
): BenchmarkSummary[] {
  throw new Error('bench: summarise is not implemented yet');
}
