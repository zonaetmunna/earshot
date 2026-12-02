/** `earshot report <run.json>`: validate a report file and print it as Markdown, JSON or a summary. */
import { readFile, writeFile } from 'node:fs/promises';
import { ReportSchema } from '@earshot/core/types';
import type { Report } from '@earshot/core/types';
import type { ReportModule } from '../core-loader.ts';
import { isNotImplemented } from '../journey-fallback.ts';
import { formatZodError } from '../options.ts';
import type { ReportOptions } from '../options.ts';
import { fallbackMarkdown, summaryLines } from '../report-utils.ts';

/** Use builder B's renderer; fall back to the simple one while it is a stub. */
export function renderReportMarkdown(mod: ReportModule | undefined, report: Report): string {
  if (!mod) return fallbackMarkdown(report);
  try {
    return mod.renderMarkdown(report);
  } catch (err) {
    if (isNotImplemented(err)) return fallbackMarkdown(report);
    throw err;
  }
}

export async function readReportFile(file: string): Promise<Report> {
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(file, 'utf8'));
  } catch (err) {
    throw new Error(`Cannot read ${file}: ${err instanceof Error ? err.message : String(err)}`, {
      cause: err,
    });
  }
  const res = ReportSchema.safeParse(raw);
  if (!res.success) {
    throw new Error(`${file} is not a valid earshot.report/v1 file:\n${formatZodError(res.error)}`);
  }
  return res.data;
}

export interface ReportDeps {
  loadReportModule: () => Promise<ReportModule>;
  log: (text: string) => void;
}

export async function reportCommand(opts: ReportOptions, deps: ReportDeps): Promise<string> {
  const report = await readReportFile(opts.file);
  let text: string;
  if (opts.format === 'json') text = `${JSON.stringify(report, null, 2)}\n`;
  else if (opts.format === 'summary') text = `${summaryLines(report).join('\n')}\n`;
  else text = renderReportMarkdown(await deps.loadReportModule(), report);

  if (opts.out) await writeFile(opts.out, text, 'utf8');
  else deps.log(text.trimEnd());
  return text;
}
