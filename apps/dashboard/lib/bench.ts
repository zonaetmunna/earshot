/**
 * Leaderboard files: `data/bench/*.json` with schema `earshot.bench-summary/v1`
 * (written by `earshot bench`). The shape is checked with the shared zod schema.
 */
import { BENCH_SUMMARY_SCHEMA_ID, BenchSummaryFileSchema } from './contract.ts';
import type { BenchSummaryFile, BenchmarkSummary } from './contract.ts';

export { BENCH_SUMMARY_SCHEMA_ID };
export type { BenchSummaryFile };

/** Check a leaderboard file. Throws one readable line per problem. */
export function parseBenchSummaryFile(raw: unknown): BenchSummaryFile {
  const res = BenchSummaryFileSchema.safeParse(raw);
  if (res.success) return res.data;
  throw new Error(
    res.error.issues.map((i) => `${i.path.join('.') || 'file'}: ${i.message}`).join('; '),
  );
}

export function toolName(row: BenchmarkSummary): string {
  return row.tool === 'axe' ? 'axe-core (rules only)' : (row.model ?? 'agent');
}

/** Best first: higher recall, then higher precision. */
export function sortLeaderboard(rows: BenchmarkSummary[]): BenchmarkSummary[] {
  return [...rows].sort((a, b) => b.recall - a.recall || b.precision - a.precision);
}
