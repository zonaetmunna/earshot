/**
 * The ONE sticky PR comment. A hidden HTML marker lets us find and update our own
 * comment on the next push, instead of adding a new one every time.
 */
import { modelLabel } from '@earshot/core/types';
import type { Finding, JourneyReport, Report } from '@earshot/core/types';

/** GitHub refuses comment bodies over 65536 characters. Stay well below. */
export const MAX_COMMENT_LENGTH = 60_000;

export function stickyMarker(commentId = 'default'): string {
  return `<!-- earshot-sticky-comment:${commentId} -->`;
}

const VERDICT: Readonly<Record<JourneyReport['verdict'], string>> = {
  completed: 'Completed',
  stuck: 'Stuck',
  flaky: 'Flaky',
  error: 'Error',
  not_testable: 'Not testable',
};

export function verdictCell(j: JourneyReport): string {
  if (j.verdict === 'flaky')
    return `Flaky (${j.repeats.total - j.repeats.completed}/${j.repeats.total} stuck)`;
  return VERDICT[j.verdict];
}

export function humanise(id: string): string {
  const text = id.replaceAll('_', ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Make text safe inside a Markdown table cell, and stop it from closing our HTML. */
export function escapeCell(text: string): string {
  return text
    .replaceAll('\\', '\\\\')
    .replaceAll('|', '\\|')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replace(/\r?\n/g, ' ');
}

function wcagLinks(f: Finding): string {
  return f.wcag.length === 0 ? '-' : f.wcag.join(' ');
}

function findingDetails(j: JourneyReport): string[] {
  const f = j.findings[0];
  if (!f) return [];
  const transcript = f.evidence.transcript.slice(-5).map((l) => `    ${l.replace(/\r?\n/g, ' ')}`);
  return [
    '<details>',
    `<summary><strong>${escapeCell(j.taskId)}</strong>: ${escapeCell(humanise(f.barrierType))} at step ${f.step} (${f.confidence} confidence)</summary>`,
    '',
    `**Goal:** ${escapeCell(j.goal)}`,
    '',
    `**Likely cause:** ${escapeCell(f.cause)}`,
    '',
    `**How to fix:** ${escapeCell(f.fixHint)}`,
    '',
    `**WCAG 2.2:** ${wcagLinks(f)}`,
    ...(transcript.length > 0 ? ['', '**What the screen reader said:**', '', ...transcript] : []),
    '',
    '</details>',
  ];
}

export interface CommentOptions {
  commentId?: string;
  /** Link to the workflow run, the artifacts or the dashboard. */
  detailsUrl?: string;
}

/** Format the PR comment for one report. */
export function formatPrComment(report: Report, opts: CommentOptions = {}): string {
  const full = buildComment(report, opts, true);
  if (full.length <= MAX_COMMENT_LENGTH) return full;
  // Too long: drop the per-journey details first, then cut the table if still needed.
  return truncate(buildComment(report, opts, false), opts.commentId);
}

function buildComment(report: Report, opts: CommentOptions, withDetails: boolean): string {
  const rows = report.journeys.map((j) => {
    const f = j.findings[0];
    return `| ${[
      escapeCell(j.taskId),
      verdictCell(j),
      f ? `step ${f.step}` : '-',
      f ? escapeCell(humanise(f.barrierType)) : '-',
      f ? wcagLinks(f) : '-',
      `${j.repeats.completed}/${j.repeats.total}`,
    ].join(' | ')} |`;
  });
  const stuck = report.journeys.filter((j) => j.verdict !== 'completed').length;
  const headline =
    report.journeys.length === 0
      ? 'No journeys were run.'
      : stuck === 0
        ? `All ${report.journeys.length} journeys completed.`
        : `${stuck} of ${report.journeys.length} journeys did not complete cleanly.`;
  const u = report.usage;
  const footer = [
    `Requests: ${u.requests} (${u.cachedRequests} from cache)`,
    `Tokens: ${u.inputTokens + u.outputTokens}`,
    `Model: ${escapeCell(modelLabel(report.model, report.provider))}`,
  ];
  if (opts.detailsUrl) footer.push(`[Details, transcripts and audio replay](${opts.detailsUrl})`);

  const body = [
    stickyMarker(opts.commentId),
    '### Earshot journey check (triage, not certification)',
    '',
    headline,
    '',
    '| Journey | Result | Stuck at | Likely barrier | WCAG | Runs completed |',
    '|---|---|---|---|---|---|',
    ...rows,
    '',
    ...(withDetails
      ? report.journeys.flatMap(findingDetails)
      : ['_Details were left out because the comment was too long. See the workflow artifacts._']),
    '',
    footer.join(' · '),
    '',
    `<sub>${escapeCell(report.disclaimer)}</sub>`,
    '',
  ].join('\n');
  return body;
}

/** Comment shown when Earshot itself failed (bad input, browser crash, ...). */
export function formatErrorComment(message: string, opts: CommentOptions = {}): string {
  const body = [
    stickyMarker(opts.commentId),
    '### Earshot journey check (triage, not certification)',
    '',
    '**Earshot could not finish the check.**',
    '',
    '```text',
    message.replaceAll('```', "'''").slice(0, 4000),
    '```',
    ...(opts.detailsUrl ? ['', `[Workflow run](${opts.detailsUrl})`] : []),
    '',
  ].join('\n');
  return truncate(body, opts.commentId);
}

export function truncate(body: string, commentId?: string): string {
  if (body.length <= MAX_COMMENT_LENGTH) return body;
  const note =
    '\n\n_The comment was too long and was cut. See the workflow artifacts for the full report._\n';
  const cut = body.slice(0, MAX_COMMENT_LENGTH - note.length);
  // Never cut the marker away; it is at the start, so this keeps it.
  return cut.startsWith(stickyMarker(commentId))
    ? cut + note
    : stickyMarker(commentId) + cut + note;
}
