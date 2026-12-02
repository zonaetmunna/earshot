/**
 * Markdown results table (DESIGN.md 6.4) and the results JSON file.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BARRIER_TYPES, type BenchmarkResult, type BenchmarkSummary } from '@earshot/core';
import type { BenchmarkError } from './harness.ts';
import { summarise, type LeaderboardRow } from './metrics.ts';
import type { AxeViolationSummary, BenchmarkCase } from '@earshot/core';

export const RESULTS_SCHEMA_ID = 'earshot.bench-results/v1';

export interface BenchmarkMeta {
  /** ISO time. */
  generatedAt: string;
  flows: number;
  cases: number;
  /** Repeats per case for agents (axe always runs once). */
  repeats: number | 'from task files';
  commit?: string;
  /** Free text, for example "oracle fake: pipeline check only". */
  note?: string;
}

export function pct(value: number | null): string {
  return value === null ? 'n/a' : `${Math.round(value * 100)}%`;
}

export function num(value: number | null, digits = 1): string {
  return value === null ? 'n/a' : value.toFixed(digits);
}

/** Escape a value for a Markdown table cell. */
export function cell(text: string): string {
  return text.replaceAll('|', '\\|').replaceAll('\n', ' ');
}

function table(header: string[], align: ('l' | 'r')[], rows: string[][]): string {
  const line = (cells: string[]) => `| ${cells.join(' | ')} |`;
  const sep = align.map((a) => (a === 'r' ? '---:' : '---'));
  return [line(header), line(sep), ...rows.map(line)].join('\n');
}

export function renderLeaderboard(rows: readonly LeaderboardRow[], meta: BenchmarkMeta): string {
  const head = [
    `Earshot benchmark · ${meta.flows} flows · ${meta.cases} cases · repeats: ${meta.repeats}` +
      ` · ${meta.generatedAt.slice(0, 10)}${meta.commit ? ` · commit ${meta.commit}` : ''}`,
  ];
  if (meta.note) head.push('', `> ${meta.note}`);

  const main = table(
    [
      'Tool / model',
      'Cases',
      'Clean done',
      'Recall',
      'Precision',
      'FP rate',
      'Outcome acc.',
      'Req/task',
      'Steps (mean/p90)',
    ],
    ['l', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'r'],
    rows.map((r) => [
      cell(r.label),
      String(r.cases),
      pct(r.cleanCompletion),
      pct(r.recall),
      pct(r.precision),
      pct(r.falsePositiveRate),
      pct(r.outcomeAccuracy),
      num(r.requestsPerTask),
      r.stepsMean === null ? 'n/a' : `${num(r.stepsMean)}/${num(r.stepsP90, 0)}`,
    ]),
  );

  const seededTypes = BARRIER_TYPES.filter((t) => rows.some((r) => r.perBarrier[t]));
  const perBarrier = table(
    ['Barrier type', ...rows.map((r) => cell(r.label))],
    ['l', ...rows.map(() => 'r' as const)],
    seededTypes.map((t) => [
      t,
      ...rows.map((r) => {
        const b = r.perBarrier[t];
        return b ? `${pct(b.found / b.seeded)} (${b.found}/${b.seeded})` : 'n/a';
      }),
    ]),
  );

  return [
    ...head,
    '',
    main,
    '',
    '**Per-barrier recall** (found / seeded, over all runs):',
    '',
    perBarrier,
    '',
    'How to read this:',
    '',
    '- **Clean done**: clean flows completed by the majority of repeats.',
    '- **Recall**: seeded barriers found. **Precision**: findings on barrier pages that match a seeded barrier.',
    '- **FP rate**: clean runs with at least one blocking finding.',
    '- **Outcome acc.**: runs where "completed" matches the expected outcome (completable or blocked).',
    '- **Req/task**: LLM requests per run (free tiers count requests, not money).',
    '- axe-core scans only the start page of each case, so it cannot see barriers that appear later.',
    '- Earshot is triage, not certification. These numbers come from our own fixture site.',
    '',
  ].join('\n');
}

export interface BenchmarkOutput {
  schema: typeof RESULTS_SCHEMA_ID;
  meta: BenchmarkMeta;
  /** Contract rows (`BenchmarkSummary`). */
  summaries: BenchmarkSummary[];
  /** The same rows with extra counts. */
  leaderboard: LeaderboardRow[];
  results: BenchmarkResult[];
  errors: BenchmarkError[];
  axeUnmapped: Record<string, AxeViolationSummary[]>;
}

export interface WriteOutputInput {
  meta: BenchmarkMeta;
  cases: BenchmarkCase[];
  results: BenchmarkResult[];
  rows: LeaderboardRow[];
  errors?: BenchmarkError[];
  axeUnmapped?: Record<string, AxeViolationSummary[]>;
}

/** Write `results.json` and `RESULTS.md` into `dir`. Returns the two paths. */
export async function writeBenchmarkOutput(
  dir: string,
  input: WriteOutputInput,
): Promise<{ json: string; markdown: string }> {
  await mkdir(dir, { recursive: true });
  const output: BenchmarkOutput = {
    schema: RESULTS_SCHEMA_ID,
    meta: input.meta,
    summaries: summarise(input.cases, input.results),
    leaderboard: input.rows,
    results: input.results,
    errors: input.errors ?? [],
    axeUnmapped: input.axeUnmapped ?? {},
  };
  const json = join(dir, 'results.json');
  const markdown = join(dir, 'RESULTS.md');
  await writeFile(json, JSON.stringify(output, null, 2) + '\n');
  await writeFile(markdown, renderLeaderboard(input.rows, input.meta));
  return { json, markdown };
}
