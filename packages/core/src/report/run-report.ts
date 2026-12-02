import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  DISCLAIMER,
  EMPTY_USAGE,
  REPORT_SCHEMA_ID,
  ReportSchema,
  type JourneyReport,
  type LlmUsage,
  type ProviderKind,
  type Report,
} from '../types.ts';
import { renderMarkdown } from './markdown.ts';

export interface BuildReportInput {
  journeys: JourneyReport[];
  /** Default: taken from the first run. */
  provider?: ProviderKind;
  model?: string;
  /** Earshot version. */
  toolVersion: string;
  generatedAt?: Date;
}

function add(a: LlmUsage, b: LlmUsage): LlmUsage {
  return {
    requests: a.requests + b.requests,
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cachedRequests: a.cachedRequests + b.cachedRequests,
  };
}

/** Build the top-level `run.json` object and validate it with `ReportSchema`. */
export function buildReport(input: BuildReportInput): Report {
  const firstRun = input.journeys[0]?.runs[0];
  const usage = input.journeys
    .flatMap((j) => j.runs)
    .reduce((acc, r) => add(acc, r.usage), { ...EMPTY_USAGE });
  return ReportSchema.parse({
    schema: REPORT_SCHEMA_ID,
    generatedAt: (input.generatedAt ?? new Date()).toISOString(),
    tool: { name: 'earshot', version: input.toolVersion },
    provider: input.provider ?? firstRun?.provider ?? 'fake',
    model: input.model ?? firstRun?.model ?? 'unknown',
    usage,
    journeys: input.journeys,
    disclaimer: DISCLAIMER,
  });
}

/** Write `run.json` and `report.md` into `dir`. Returns the two paths. */
export async function writeReportFiles(
  report: Report,
  dir: string,
  opts: { detailsUrl?: string } = {},
): Promise<{ json: string; markdown: string }> {
  const valid = ReportSchema.parse(report);
  await mkdir(dir, { recursive: true });
  const json = join(dir, 'run.json');
  const markdown = join(dir, 'report.md');
  await writeFile(json, `${JSON.stringify(valid, null, 2)}\n`, 'utf8');
  await writeFile(markdown, renderMarkdown(valid, opts), 'utf8');
  return { json, markdown };
}
