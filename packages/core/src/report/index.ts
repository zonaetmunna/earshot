/**
 * Report writer (owner: builder B).
 * Builds run.json (validated with ReportSchema) and report.md (PR comment shape).
 * WCAG criteria and fix hints come from fixed tables, never from the LLM.
 */
export { BARRIER_INFO, SYMPTOM_GUESS, SYMPTOM_LABEL } from './barriers.ts';
export type { BarrierInfo } from './barriers.ts';
export {
  findingFromSymptom,
  makeFinding,
  normaliseFinding,
  transcriptAround,
  transcriptLine,
} from './findings.ts';
export type { MakeFindingInput } from './findings.ts';
export { buildJourneyReport, mergeFindings, stopPlace } from './journey-report.ts';
export type { BuildJourneyReportOptions } from './journey-report.ts';
export { cell, renderMarkdown } from './markdown.ts';
export { buildReport, writeReportFiles } from './run-report.ts';
export type { BuildReportInput } from './run-report.ts';
export { WCAG_INFO, wcagLinks } from './wcag.ts';
export type { WcagInfo } from './wcag.ts';
