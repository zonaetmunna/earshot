/**
 * Small, pure helpers around the `Report` type: build it, add up usage, decide the
 * exit code, and a plain Markdown fallback used while builder B's renderer is a stub.
 */
import {
  DISCLAIMER,
  EMPTY_USAGE,
  REPORT_SCHEMA_ID,
  ReportSchema,
  modelLabel,
} from '@earshot/core/types';
import type { JourneyReport, LlmUsage, ProviderKind, Report } from '@earshot/core/types';
import type { FailOn } from './options.ts';

export function addUsage(a: LlmUsage, b: LlmUsage): LlmUsage {
  return {
    requests: a.requests + b.requests,
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cachedRequests: a.cachedRequests + b.cachedRequests,
  };
}

export interface BuildReportInput {
  journeys: JourneyReport[];
  provider: ProviderKind;
  model: string;
  version: string;
  now?: Date;
}

/** Build and validate the top-level run.json object. */
export function buildReport(input: BuildReportInput): Report {
  const usage = input.journeys
    .flatMap((j) => j.runs)
    .reduce((sum, run) => addUsage(sum, run.usage), EMPTY_USAGE);
  return ReportSchema.parse({
    schema: REPORT_SCHEMA_ID,
    generatedAt: (input.now ?? new Date()).toISOString(),
    tool: { name: 'earshot', version: input.version },
    provider: input.provider,
    model: input.model,
    usage,
    journeys: input.journeys,
    disclaimer: DISCLAIMER,
  });
}

/**
 * Should the command fail (exit code 1)?
 * - `never`: never.
 * - `blocker`: a journey is stuck or errored (a user could not finish it).
 * - `any`: anything but a clean `completed` verdict, or any finding at all.
 */
export function shouldFail(report: Report, failOn: FailOn): boolean {
  if (failOn === 'never') return false;
  if (failOn === 'blocker') {
    return report.journeys.some((j) => j.verdict === 'stuck' || j.verdict === 'error');
  }
  return report.journeys.some((j) => j.verdict !== 'completed' || j.findings.length > 0);
}

const VERDICT_LABEL: Readonly<Record<JourneyReport['verdict'], string>> = {
  completed: 'Completed',
  stuck: 'Stuck',
  flaky: 'Flaky',
  error: 'Error',
  not_testable: 'Not testable',
};

export function verdictLabel(j: JourneyReport): string {
  if (j.verdict === 'flaky') {
    const stuck = j.repeats.total - j.repeats.completed;
    return `Flaky (${stuck}/${j.repeats.total} stuck)`;
  }
  return VERDICT_LABEL[j.verdict];
}

/** `div_as_button` -> `Div as button`. */
export function humanise(id: string): string {
  const text = id.replaceAll('_', ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** One plain line per journey, for the terminal. */
export function summaryLines(report: Report): string[] {
  const lines = report.journeys.map((j) => {
    const first = j.findings[0];
    const where = first ? ` at step ${first.step}: ${humanise(first.barrierType)}` : '';
    const error = j.runs.find((r) => r.error)?.error;
    const why = error && j.verdict === 'error' ? `\n${' '.repeat(23)}${error}` : '';
    return `${verdictLabel(j).padEnd(22)} ${j.taskId}${where}${why}`;
  });
  const u = report.usage;
  lines.push(
    '',
    `Model: ${modelLabel(report.model, report.provider)} · Requests: ${u.requests} (${u.cachedRequests} from cache) · Tokens: ${u.inputTokens + u.outputTokens}`,
    report.disclaimer,
  );
  return lines;
}

const cell = (s: string): string => s.replaceAll('|', '\\|').replaceAll('\n', ' ');

/** Simple Markdown report. Used only when the real renderer is not available yet. */
export function fallbackMarkdown(report: Report): string {
  const rows = report.journeys.map((j) => {
    const f = j.findings[0];
    return [
      j.taskId,
      verdictLabel(j),
      f ? `step ${f.step}` : '-',
      f ? humanise(f.barrierType) : '-',
      f && f.wcag.length > 0 ? f.wcag.join(' ') : '-',
      `${j.repeats.completed}/${j.repeats.total}`,
    ]
      .map(cell)
      .join(' | ');
  });
  return [
    '### Earshot journey check (triage, not certification)',
    '',
    '| Journey | Result | Stuck at | Likely barrier | WCAG | Completed runs |',
    '|---|---|---|---|---|---|',
    ...rows.map((r) => `| ${r} |`),
    '',
    `Model: ${report.model} · Requests: ${report.usage.requests} · Tokens: ${report.usage.inputTokens + report.usage.outputTokens}`,
    '',
    `> ${report.disclaimer}`,
    '',
  ].join('\n');
}
