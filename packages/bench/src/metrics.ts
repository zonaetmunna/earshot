/**
 * Benchmark metrics (DESIGN.md 6.2). Pure functions: cases + results in, table rows out.
 *
 * - Clean completion: clean cases where the MAJORITY of repeats completed / clean cases.
 * - Recall: tp / (tp + fn), over runs on barrier cases.
 * - Precision: tp / (tp + fp), over runs on barrier cases.
 * - False-positive rate: clean runs with at least one blocking finding / clean runs.
 * - Steps and requests per task: over agent runs.
 * Rates are 0..1. A rate with nothing to count is 0 for recall/precision/FP rate (the
 * contract type needs a number) and `null` for the optional extras.
 */
import {
  EMPTY_USAGE,
  type BarrierType,
  type BenchmarkCase,
  type BenchmarkResult,
  type BenchmarkSummary,
  type Finding,
  type LlmUsage,
  type ProviderKind,
} from '@earshot/core';
import { matchFindings, type MatchOptions } from './match.ts';
import { mean, percentile, ratio } from './stats.ts';

/** Barrier types that stop a screen-reader user. `unknown` counts as blocking. */
export const BLOCKING_TYPES: ReadonlySet<BarrierType> = new Set<BarrierType>([
  'focus_trap',
  'div_as_button',
  'unlabeled_input',
  'unannounced_error',
  'modal_no_focus',
  'custom_select_no_aria',
  'image_captcha',
  'infinite_scroll',
  'icon_button_no_name',
  'date_picker_mouse_only',
  'unknown',
]);

export function isBlockingFinding(f: Pick<Finding, 'barrierType'>): boolean {
  return BLOCKING_TYPES.has(f.barrierType);
}

export interface BarrierRecall {
  seeded: number;
  found: number;
}

/** A leaderboard row: the contract `BenchmarkSummary` plus extra counts. */
export interface LeaderboardRow extends BenchmarkSummary {
  /** Name shown in the table, for example `qwen3:4b-instruct (ollama)` or `axe-core (rules)`. */
  label: string;
  provider?: ProviderKind;
  runs: number;
  cleanCases: number;
  barrierCases: number;
  tp: number;
  fp: number;
  fn: number;
  /** False-positive findings on clean runs (all types). */
  cleanFalsePositives: number;
  /** Runs where "completed" equals the case's expected outcome. Agent only. */
  outcomeAccuracy: number | null;
  /** Runs on blocked cases that did NOT complete. Agent only. */
  blockedDetection: number | null;
  requestsPerTask: number | null;
  tokensPerTask: number | null;
  /** Cases where all repeats agree on completed or not. Agent only, needs repeats. */
  stability: number | null;
  /** Runs that ended with status `error`. */
  errors: number;
  perBarrier: Partial<Record<BarrierType, BarrierRecall>>;
}

export function addUsage(a: LlmUsage, b: LlmUsage): LlmUsage {
  return {
    requests: a.requests + b.requests,
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cachedRequests: a.cachedRequests + b.cachedRequests,
  };
}

/** Group key: one row per tool + provider + model. */
export function groupKey(r: Pick<BenchmarkResult, 'tool' | 'provider' | 'model'>): string {
  return [r.tool, r.provider ?? '', r.model ?? ''].join('|');
}

export function rowLabel(r: Pick<BenchmarkResult, 'tool' | 'provider' | 'model'>): string {
  if (r.tool === 'axe') return r.model ?? 'axe-core (rules)';
  const model = r.model ?? 'agent';
  // The rule-based baseline runs under the "fake" provider kind, but it uses no LLM at all.
  if (model.startsWith('baseline-rules')) return `${model} (no LLM)`;
  return r.provider ? `${model} (${r.provider})` : model;
}

export function isCleanCase(c: BenchmarkCase): boolean {
  return c.barriers.length === 0;
}

const completed = (r: BenchmarkResult) => r.status === 'completed';

/** Match options for a result: static tools ignore the step window. */
export function matchOptionsFor(
  r: Pick<BenchmarkResult, 'tool'>,
  base: MatchOptions = {},
): MatchOptions {
  return r.tool === 'axe' ? { ...base, ignoreLocation: true } : base;
}

function summariseGroup(
  results: readonly BenchmarkResult[],
  caseById: ReadonlyMap<string, BenchmarkCase>,
  match: MatchOptions,
): LeaderboardRow {
  const first = results[0]!;
  const isAgent = first.tool === 'agent';
  const byCase = new Map<string, BenchmarkResult[]>();
  for (const r of results) byCase.set(r.caseId, [...(byCase.get(r.caseId) ?? []), r]);
  const caseOf = (r: BenchmarkResult) => caseById.get(r.caseId)!;

  const cleanRuns = results.filter((r) => isCleanCase(caseOf(r)));
  const barrierRuns = results.filter((r) => !isCleanCase(caseOf(r)));
  const cleanCaseIds = [...byCase.keys()].filter((id) => isCleanCase(caseById.get(id)!));

  const sum = (rs: readonly BenchmarkResult[], k: 'tp' | 'fp' | 'fn') =>
    rs.reduce((n, r) => n + r.match[k], 0);
  const tp = sum(barrierRuns, 'tp');
  const fp = sum(barrierRuns, 'fp');
  const fn = sum(barrierRuns, 'fn');

  const cleanDone = cleanCaseIds.filter((id) => {
    const runs = byCase.get(id)!;
    return runs.filter(completed).length * 2 > runs.length;
  }).length;

  const perBarrier: Partial<Record<BarrierType, BarrierRecall>> = {};
  for (const r of barrierRuns) {
    const c = caseOf(r);
    const m = matchFindings(c.barriers, r.findings, matchOptionsFor(r, match));
    c.barriers.forEach((b, i) => {
      const entry = (perBarrier[b.type] ??= { seeded: 0, found: 0 });
      entry.seeded += 1;
      if (m.barrierFound[i]) entry.found += 1;
    });
  }

  const steps = results.map((r) => r.steps);
  const usage = results.reduce((u, r) => addUsage(u, r.usage), EMPTY_USAGE);
  const blockedRuns = results.filter((r) => !caseOf(r).completable);
  const multi = [...byCase.values()].filter((runs) => runs.length > 1);

  const row: LeaderboardRow = {
    tool: first.tool,
    label: rowLabel(first),
    cases: byCase.size,
    cleanCompletion: isAgent ? ratio(cleanDone, cleanCaseIds.length, null) : null,
    recall: ratio(tp, tp + fn, 0),
    precision: ratio(tp, tp + fp, 0),
    falsePositiveRate: ratio(
      cleanRuns.filter((r) => r.findings.some(isBlockingFinding)).length,
      cleanRuns.length,
      0,
    ),
    stepsMean: isAgent ? mean(steps) : null,
    stepsP90: isAgent ? percentile(steps, 90) : null,
    usage,
    runs: results.length,
    cleanCases: cleanCaseIds.length,
    barrierCases: byCase.size - cleanCaseIds.length,
    tp,
    fp,
    fn,
    cleanFalsePositives: sum(cleanRuns, 'fp'),
    outcomeAccuracy: isAgent
      ? ratio(
          results.filter((r) => completed(r) === caseOf(r).completable).length,
          results.length,
          null,
        )
      : null,
    blockedDetection: isAgent
      ? ratio(blockedRuns.filter((r) => !completed(r)).length, blockedRuns.length, null)
      : null,
    requestsPerTask: isAgent ? ratio(usage.requests, results.length, null) : null,
    tokensPerTask: isAgent
      ? ratio(usage.inputTokens + usage.outputTokens, results.length, null)
      : null,
    stability: isAgent
      ? ratio(
          multi.filter((runs) => new Set(runs.map(completed)).size === 1).length,
          multi.length,
          null,
        )
      : null,
    errors: results.filter((r) => r.status === 'error').length,
    perBarrier,
  };
  if (first.model !== undefined) row.model = first.model;
  if (first.provider !== undefined) row.provider = first.provider;
  return row;
}

/** One row per tool/provider/model, in first-seen order. */
export function summariseDetailed(
  cases: readonly BenchmarkCase[],
  results: readonly BenchmarkResult[],
  match: MatchOptions = {},
): LeaderboardRow[] {
  const caseById = new Map(cases.map((c) => [c.id, c]));
  const groups = new Map<string, BenchmarkResult[]>();
  for (const r of results) {
    if (!caseById.has(r.caseId)) throw new Error(`bench: result for unknown case "${r.caseId}"`);
    const key = groupKey(r);
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups.values()].map((rs) => summariseGroup(rs, caseById, match));
}

/** The contract rows (DESIGN.md 6.4). */
export function summarise(cases: BenchmarkCase[], results: BenchmarkResult[]): BenchmarkSummary[] {
  return summariseDetailed(cases, results).map((row) => {
    const s: BenchmarkSummary = {
      tool: row.tool,
      cases: row.cases,
      cleanCompletion: row.cleanCompletion,
      recall: row.recall,
      precision: row.precision,
      falsePositiveRate: row.falsePositiveRate,
      stepsMean: row.stepsMean,
      stepsP90: row.stepsP90,
      usage: row.usage,
    };
    if (row.model !== undefined) s.model = row.model;
    return s;
  });
}
