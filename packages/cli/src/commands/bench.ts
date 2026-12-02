/**
 * `earshot bench` has two modes:
 * - run: run agents (and axe-core) over the fixture site with @earshot/bench, then write
 *   results.json, RESULTS.md and leaderboard.json (the dashboard file).
 * - score: read existing cases and results and print the leaderboard.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import {
  BENCH_SUMMARY_SCHEMA_ID,
  BenchmarkCaseSchema,
  BenchmarkResultSchema,
} from '@earshot/core/types';
import type { BenchSummaryFile, BenchmarkSummary } from '@earshot/core/types';
import type * as BenchPackage from '@earshot/bench';
import type { ProvidersModule } from '../core-loader.ts';
import { formatZodError } from '../options.ts';
import { toProviderConfig } from './run.ts';
import type { BenchOptions, BenchRunOptions, BenchScoreOptions } from '../options.ts';

/** The parts of @earshot/bench this command uses. */
export type BenchModule = Pick<
  typeof BenchPackage,
  'summarise' | 'runFixtureBenchmark' | 'createCoreAgent'
>;

/** File the dashboard's leaderboard page reads (apps/dashboard/data/bench/*.json). */
export { BENCH_SUMMARY_SCHEMA_ID } from '@earshot/core/types';
export type { BenchSummaryFile } from '@earshot/core/types';

/** Load @earshot/bench lazily, so `earshot run` does not pay for it. */
export async function loadBenchModule(): Promise<BenchModule> {
  const mod: BenchModule = await import('@earshot/bench');
  return mod;
}

/** Read a JSON array file, or a JSONL file (one object per line). */
async function readJsonList<T>(file: string, schema: z.ZodType<T>): Promise<T[]> {
  const text = await readFile(file, 'utf8');
  const items: unknown = file.endsWith('.jsonl')
    ? text
        .split('\n')
        .filter((l) => l.trim() !== '')
        .map((l) => JSON.parse(l) as unknown)
    : JSON.parse(text);
  const res = z.array(schema).safeParse(items);
  if (!res.success) throw new Error(`${file}: ${formatZodError(res.error)}`);
  return res.data;
}

const pct = (n: number | null): string => (n === null ? 'n/a' : `${Math.round(n * 100)}%`);
const num = (n: number | null): string => (n === null ? 'n/a' : String(Math.round(n * 10) / 10));

/** The results table from DESIGN.md 6.4, with requests instead of dollars (zero-cost rule). */
export function formatLeaderboard(rows: BenchmarkSummary[]): string {
  const sorted = [...rows].sort((a, b) => b.recall - a.recall || b.precision - a.precision);
  const lines = [
    '| Tool / model | Cases | Clean done | Recall | Precision | FP rate | Steps (mean/p90) | Requests |',
    '|---|--:|--:|--:|--:|--:|--:|--:|',
    ...sorted.map(
      (r) =>
        `| ${r.tool === 'axe' ? 'axe-core (rules)' : (r.model ?? 'agent')} | ${r.cases} | ${pct(r.cleanCompletion)} | ${pct(r.recall)} | ${pct(r.precision)} | ${pct(r.falsePositiveRate)} | ${r.stepsMean === null ? 'n/a' : `${num(r.stepsMean)}/${num(r.stepsP90)}`} | ${r.usage.requests} |`,
    ),
  ];
  return lines.join('\n');
}

export interface BenchDeps {
  loadBenchModule: () => Promise<BenchModule>;
  /** Needed only for `--agent llm`. */
  loadProviders?: () => Promise<ProvidersModule>;
  env?: NodeJS.ProcessEnv;
  log: (text: string) => void;
  now: () => Date;
}

/** Build the agent list: names for the built-in agents, a real agent for `llm`. */
async function benchAgents(
  opts: BenchRunOptions,
  bench: BenchModule,
  deps: BenchDeps,
): Promise<Parameters<BenchModule['runFixtureBenchmark']>[0]['agents']> {
  const agents: Parameters<BenchModule['runFixtureBenchmark']>[0]['agents'][number][] = [];
  for (const name of opts.agents) {
    if (name !== 'llm') {
      agents.push(name);
      continue;
    }
    if (!opts.llm || !deps.loadProviders) throw new Error('bench: --agent llm needs a provider');
    const providers = await deps.loadProviders();
    const env = deps.env ?? process.env;
    const provider = providers.createProvider(toProviderConfig(opts.llm, env), {
      cacheDir: opts.llm.cacheDir,
      env,
    });
    agents.push(bench.createCoreAgent({ provider }));
  }
  return agents;
}

export async function benchCommand(opts: BenchOptions, deps: BenchDeps): Promise<BenchSummaryFile> {
  return opts.mode === 'run' ? benchRun(opts, deps) : benchScore(opts, deps);
}

async function benchRun(opts: BenchRunOptions, deps: BenchDeps): Promise<BenchSummaryFile> {
  const bench = await deps.loadBenchModule();
  const progress = opts.json ? () => undefined : deps.log;
  const out = await bench.runFixtureBenchmark({
    agents: await benchAgents(opts, bench, deps),
    axe: opts.axe,
    ...(opts.repeats !== undefined ? { repeats: opts.repeats } : {}),
    filter: opts.filter,
    ...(opts.baseUrl !== undefined ? { baseUrl: opts.baseUrl } : {}),
    outDir: opts.out,
    onProgress: (e) => {
      if (e.kind === 'error') progress(`  error  ${e.caseId}: ${e.message ?? ''}`);
      else if (e.kind === 'axe') progress(`  axe    ${e.caseId}: ${e.violations ?? 0} violations`);
      else progress(`  agent  ${e.caseId} #${e.repeatIndex ?? 0}: ${e.status ?? ''}`);
    },
  });
  const file: BenchSummaryFile = {
    schema: BENCH_SUMMARY_SCHEMA_ID,
    generatedAt: deps.now().toISOString(),
    ...(out.note ? { note: out.note } : {}),
    rows: out.summaries,
  };
  await mkdir(opts.out, { recursive: true });
  const leaderboard = join(opts.out, 'leaderboard.json');
  await writeFile(leaderboard, `${JSON.stringify(file, null, 2)}\n`, 'utf8');
  if (opts.json) {
    deps.log(JSON.stringify({ results: out.json, markdown: out.markdown, leaderboard }));
  } else {
    deps.log('');
    deps.log(formatLeaderboard(out.summaries));
    deps.log('');
    deps.log(`Wrote ${out.markdown}, ${out.json} and ${leaderboard}`);
    if (out.errors > 0) deps.log(`${out.errors} errors (see results.json)`);
  }
  return file;
}

async function benchScore(opts: BenchScoreOptions, deps: BenchDeps): Promise<BenchSummaryFile> {
  const [cases, results] = await Promise.all([
    readJsonList(opts.cases, BenchmarkCaseSchema),
    readJsonList(opts.results, BenchmarkResultSchema),
  ]);
  const bench = await deps.loadBenchModule();
  const rows = bench.summarise(cases, results);
  const file: BenchSummaryFile = {
    schema: BENCH_SUMMARY_SCHEMA_ID,
    generatedAt: deps.now().toISOString(),
    rows,
  };
  if (opts.out) await writeFile(opts.out, `${JSON.stringify(file, null, 2)}\n`, 'utf8');
  deps.log(opts.json ? JSON.stringify(file) : formatLeaderboard(rows));
  return file;
}
