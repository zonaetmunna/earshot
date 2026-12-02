import {
  JourneyReportSchema,
  type Finding,
  type JourneyReport,
  type JourneyResult,
} from '../types.ts';

/** Where a failed run stopped: the main finding's barrier + symptom, or the status. */
export function stopPlace(run: JourneyResult): string {
  const f = run.findings[0];
  return f ? `${f.barrierType}|${f.symptom}` : `status:${run.status}`;
}

function findingKey(f: Finding): string {
  return `${f.barrierType}|${f.symptom}`;
}

/**
 * Merge findings over repeats. A finding seen in at least 2 runs, and in at least half
 * of the runs, is confirmed (confidence `high`). Seen once in several runs: `low` (flaky).
 * With one run only, the finding keeps its own confidence.
 */
export function mergeFindings(runs: readonly JourneyResult[]): Finding[] {
  const groups = new Map<string, { first: Finding; runs: Set<number> }>();
  runs.forEach((run, i) => {
    for (const f of run.findings) {
      const k = findingKey(f);
      const g = groups.get(k);
      if (g) g.runs.add(i);
      else groups.set(k, { first: f, runs: new Set([i]) });
    }
  });
  const total = runs.length;
  const merged = [...groups.values()].map(({ first, runs: seen }) => {
    const count = seen.size;
    if (total === 1) return first;
    const confirmed = count >= 2 && count * 2 >= total;
    return { ...first, confidence: confirmed ? ('high' as const) : ('low' as const) };
  });
  // Most-seen first, then earliest step.
  const seenCount = (f: Finding): number => groups.get(findingKey(f))?.runs.size ?? 0;
  return merged.sort((a, b) => seenCount(b) - seenCount(a) || a.step - b.step);
}

export interface BuildJourneyReportOptions {
  /** The task goal (runs do not carry it). Default: the task id. */
  goal?: string;
}

/** Turn the repeats of one task into a `JourneyReport` with a verdict. */
export function buildJourneyReport(
  runs: JourneyReport['runs'],
  opts: BuildJourneyReportOptions = {},
): JourneyReport {
  const first = runs[0];
  if (!first) throw new Error('report: buildJourneyReport needs at least one run');
  const taskId = first.taskId;
  if (runs.some((r) => r.taskId !== taskId)) {
    throw new Error('report: all runs in one journey report must have the same taskId');
  }
  const total = runs.length;
  const completed = runs.filter((r) => r.status === 'completed').length;
  const errors = runs.filter((r) => r.status === 'error').length;
  const notTestable = runs.filter((r) => r.status === 'not_testable').length;

  const failed = runs.filter((r) => r.status !== 'completed');
  const places = new Map<string, number>();
  for (const r of failed) places.set(stopPlace(r), (places.get(stopPlace(r)) ?? 0) + 1);
  const stuckSamePlace = Math.max(0, ...places.values());

  let verdict: JourneyReport['verdict'];
  if (completed === total) verdict = 'completed';
  else if (errors === total) verdict = 'error';
  else if (notTestable === total) verdict = 'not_testable';
  else if (completed === 0) verdict = 'stuck';
  else verdict = 'flaky';

  return JourneyReportSchema.parse({
    taskId,
    goal: opts.goal ?? taskId,
    verdict,
    repeats: { total, completed, stuckSamePlace },
    findings: mergeFindings(runs),
    runs,
  });
}
