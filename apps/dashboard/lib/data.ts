/**
 * Reads report and leaderboard JSON files at build time (static export, no server).
 * Server-only: uses node:fs. Pages call these in server components.
 */
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { ReportSchema } from './contract.ts';
import type { Report } from './contract.ts';
import { parseBenchSummaryFile } from './bench.ts';
import type { BenchSummaryFile } from './bench.ts';

export interface LoadedReport {
  /** URL-safe id from the file name (without `.json`). */
  id: string;
  file: string;
  /** File name starts with `sample-`: made-up data for the demo. */
  sample: boolean;
  report: Report;
}

export interface LoadedLeaderboard {
  id: string;
  sample: boolean;
  data: BenchSummaryFile;
}

export interface LoadProblem {
  file: string;
  message: string;
}

export function dataDir(): string {
  return process.env.EARSHOT_DATA_DIR ?? join(process.cwd(), 'data');
}

const isSample = (name: string): boolean => name.toLowerCase().startsWith('sample-');
const idOf = (name: string): string => name.replace(/\.json$/i, '').replace(/[^a-zA-Z0-9_-]/g, '-');

async function jsonFiles(dir: string): Promise<string[]> {
  try {
    const names = await readdir(dir);
    return names.filter((n) => n.toLowerCase().endsWith('.json')).sort();
  } catch {
    return [];
  }
}

/**
 * Load every valid report. Invalid files are skipped and listed in `problems`, so one bad
 * file does not break the whole site.
 */
export async function loadReports(
  dir = dataDir(),
): Promise<{ reports: LoadedReport[]; problems: LoadProblem[] }> {
  const reports: LoadedReport[] = [];
  const problems: LoadProblem[] = [];
  for (const file of await jsonFiles(dir)) {
    try {
      const raw: unknown = JSON.parse(await readFile(join(dir, file), 'utf8'));
      const res = ReportSchema.safeParse(raw);
      if (!res.success) {
        problems.push({ file, message: res.error.issues[0]?.message ?? 'invalid report' });
        continue;
      }
      reports.push({ id: idOf(file), file, sample: isSample(file), report: res.data });
    } catch (err) {
      problems.push({ file, message: err instanceof Error ? err.message : String(err) });
    }
  }
  // Newest first.
  reports.sort((a, b) => b.report.generatedAt.localeCompare(a.report.generatedAt));
  return { reports, problems };
}

export async function loadReport(id: string, dir = dataDir()): Promise<LoadedReport | undefined> {
  const { reports } = await loadReports(dir);
  return reports.find((r) => r.id === id);
}

export async function loadLeaderboards(
  dir = join(dataDir(), 'bench'),
): Promise<LoadedLeaderboard[]> {
  const out: LoadedLeaderboard[] = [];
  for (const file of await jsonFiles(dir)) {
    try {
      const data = parseBenchSummaryFile(JSON.parse(await readFile(join(dir, file), 'utf8')));
      out.push({ id: idOf(file), sample: isSample(file), data });
    } catch {
      // Skip files that are unreadable or have the wrong shape.
    }
  }
  return out.sort((a, b) => b.data.generatedAt.localeCompare(a.data.generatedAt));
}
