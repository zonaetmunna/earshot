/**
 * Run the benchmark over the fixture site: start the fixture server (unless a base URL is
 * given), run the agents and the optional axe-core baseline, score, and write
 * results.json + RESULTS.md. Used by `node packages/bench/src/cli.ts` and `earshot bench`.
 */
import { resolve } from 'node:path';
import { createPlaywrightAxeScanner, type PlaywrightAxeScanner } from './axe-playwright.ts';
import { createBaselineAgent } from './core-agent.ts';
import { createOracleAgent } from './fake.ts';
import { runBenchmark, type AgentUnderTest, type ProgressEvent } from './harness.ts';
import { writeBenchmarkOutput } from './leaderboard.ts';
import { DEFAULT_MANIFEST_PATH, filterCases, loadManifest, toBenchmarkCase } from './manifest.ts';
import { summarise, summariseDetailed, type LeaderboardRow } from './metrics.ts';
import type { BenchmarkSummary } from '@earshot/core';
import { createTaskLoader } from './task.ts';

/** Agents this function can build by name. LLM agents use `createCoreAgent` directly. */
export const NAMED_AGENTS = ['baseline', 'oracle'] as const;
export type NamedAgent = (typeof NAMED_AGENTS)[number];

export interface FixtureBenchmarkOptions {
  /** Agents by name, or ready-made agents (for example an LLM agent). */
  agents: readonly (NamedAgent | AgentUnderTest)[];
  axe?: boolean;
  /** Repeats per case. Default: what each task file says. */
  repeats?: number;
  /** Only cases whose id contains one of these words. */
  filter?: readonly string[];
  manifestPath?: string;
  /** Use a running site instead of starting the fixture server. */
  baseUrl?: string;
  outDir: string;
  env?: Readonly<Record<string, string | undefined>>;
  onProgress?: (e: ProgressEvent) => void;
}

export interface FixtureBenchmarkOutcome {
  json: string;
  markdown: string;
  rows: LeaderboardRow[];
  /** Contract rows (`BenchmarkSummary`), for the dashboard's leaderboard file. */
  summaries: BenchmarkSummary[];
  /** Short note on which agents made these numbers, if any needs one. */
  note?: string;
  errors: number;
}

export function namedAgent(name: NamedAgent): AgentUnderTest {
  return name === 'baseline'
    ? createBaselineAgent()
    : createOracleAgent({ missEvery: 5, falseAlarmEvery: 9 });
}

function notesFor(agents: readonly AgentUnderTest[]): string | undefined {
  const notes: string[] = [];
  if (agents.some((a) => a.model === 'oracle')) {
    notes.push(
      'The oracle agent is a fake that reads the answers. Its rows only check the pipeline.',
    );
  }
  if (agents.some((a) => a.model === 'baseline-rules')) {
    notes.push(
      'baseline-rules is a simple rule-based agent with no LLM. It drives the real browser and virtual screen reader.',
    );
  }
  return notes.length > 0 ? notes.join(' ') : undefined;
}

export async function runFixtureBenchmark(
  opts: FixtureBenchmarkOptions,
): Promise<FixtureBenchmarkOutcome> {
  const agents = opts.agents.map((a) => (typeof a === 'string' ? namedAgent(a) : a));
  if (agents.length === 0 && !opts.axe) {
    throw new Error('nothing to run: give at least one agent, or turn on axe');
  }
  if (opts.repeats !== undefined && (!Number.isInteger(opts.repeats) || opts.repeats < 1)) {
    throw new Error('repeats must be a whole number of 1 or more');
  }

  const { manifest, root } = await loadManifest(
    resolve(opts.manifestPath ?? DEFAULT_MANIFEST_PATH),
  );
  const cases = filterCases(manifest.cases, opts.filter ?? []).map(toBenchmarkCase);
  if (cases.length === 0) throw new Error('no case matches the filter');

  let baseUrl = opts.baseUrl;
  let stopServer: (() => Promise<void>) | undefined;
  if (baseUrl === undefined) {
    const fixtures = await import('@earshot/fixtures');
    const server = await fixtures.startFixtureServer({ root: fixtures.PAGES_DIR });
    baseUrl = server.url;
    stopServer = () => server.close();
  }

  let scanner: PlaywrightAxeScanner | undefined;
  try {
    if (opts.axe) scanner = await createPlaywrightAxeScanner();
    const run = await runBenchmark({
      cases,
      loadTask: createTaskLoader({ root, baseUrl, vars: opts.env ?? process.env }),
      agents,
      ...(opts.repeats !== undefined ? { repeats: opts.repeats } : {}),
      ...(scanner ? { axe: { scanner } } : {}),
      ...(opts.onProgress ? { onProgress: opts.onProgress } : {}),
    });
    const rows = summariseDetailed(cases, run.results);
    const note = notesFor(agents);
    const paths = await writeBenchmarkOutput(resolve(opts.outDir), {
      meta: {
        generatedAt: new Date().toISOString(),
        flows: new Set(cases.map((c) => c.flow)).size,
        cases: cases.length,
        repeats: opts.repeats ?? 'from task files',
        ...(note ? { note } : {}),
      },
      cases,
      results: run.results,
      rows,
      errors: run.errors,
      axeUnmapped: run.axeUnmapped,
    });
    return {
      ...paths,
      rows,
      summaries: summarise(cases, run.results),
      ...(note ? { note } : {}),
      errors: run.errors.length,
    };
  } finally {
    await scanner?.close();
    await stopServer?.();
  }
}
