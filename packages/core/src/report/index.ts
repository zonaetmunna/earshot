/**
 * Report writer (owner: builder B).
 * Builds run.json (validated with ReportSchema) and report.md (PR comment shape).
 *
 * Stub: replace with the real implementation. Keep the exported names.
 */
import type { JourneyReport, Report } from '../types.ts';

export function renderMarkdown(_report: Report): string {
  throw new Error('report: renderMarkdown is not implemented yet');
}

export function buildJourneyReport(_runs: JourneyReport['runs']): JourneyReport {
  throw new Error('report: buildJourneyReport is not implemented yet');
}
