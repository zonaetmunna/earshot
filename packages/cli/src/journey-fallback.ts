/**
 * Fallbacks used only while builder B's report module is a stub (it throws
 * "not implemented"). The real versions live in @earshot/core/report.
 */
import { EMPTY_USAGE } from '@earshot/core/types';
import type { JourneyReport, JourneyResult, ProviderKind, TaskSpec } from '@earshot/core/types';

export function isNotImplemented(err: unknown): boolean {
  return err instanceof Error && /not implemented/i.test(err.message);
}

/** A JourneyResult for a run that crashed before the agent could report anything. */
export function errorResult(input: {
  task: TaskSpec;
  repeatIndex: number;
  provider: ProviderKind;
  model: string;
  startedAt: Date;
  error: unknown;
}): JourneyResult {
  return {
    taskId: input.task.id,
    repeatIndex: input.repeatIndex,
    status: 'error',
    provider: input.provider,
    model: input.model,
    modelFallback: false,
    steps: [],
    findings: [],
    usage: { ...EMPTY_USAGE },
    success: { ok: false, matched: [] },
    startedAt: input.startedAt.toISOString(),
    finishedAt: new Date().toISOString(),
    error: input.error instanceof Error ? input.error.message : String(input.error),
  };
}

/** Majority vote over repeats. Simple on purpose; the real one also merges findings. */
export function fallbackJourneyReport(goal: string, runs: JourneyResult[]): JourneyReport {
  const first = runs[0];
  if (!first) throw new Error('Cannot build a journey report from zero runs.');
  const total = runs.length;
  const completed = runs.filter((r) => r.status === 'completed').length;
  const errors = runs.filter((r) => r.status === 'error').length;
  const notTestable = runs.filter((r) => r.status === 'not_testable').length;
  let verdict: JourneyReport['verdict'];
  if (errors === total) verdict = 'error';
  else if (notTestable === total) verdict = 'not_testable';
  else if (completed === total) verdict = 'completed';
  else if (completed === 0) verdict = 'stuck';
  else verdict = 'flaky';
  const stuckSteps = runs.map((r) => r.findings[0]?.step).filter((s) => s !== undefined);
  const mostCommon = Math.max(
    0,
    ...stuckSteps.map((s) => stuckSteps.filter((x) => x === s).length),
  );
  return {
    taskId: first.taskId,
    goal,
    verdict,
    repeats: { total, completed, stuckSamePlace: mostCommon },
    findings: runs.flatMap((r) => r.findings).slice(0, 10),
    runs,
  };
}
