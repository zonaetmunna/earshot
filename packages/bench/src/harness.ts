/**
 * The benchmark harness: run agents (and axe-core) over the cases, score each run.
 *
 * The harness knows nothing about browsers or LLMs. An agent is anything with a `run`
 * function that returns a `JourneyResult`; axe is anything with a `scan(url)` function.
 * Tests use fakes; the CLI wires the real runner and providers.
 */
import {
  EMPTY_USAGE,
  type AxeViolationSummary,
  type BenchmarkCase,
  type BenchmarkResult,
  type Finding,
  type JourneyResult,
  type ProviderKind,
  type TaskSpec,
} from '@earshot/core';
import { axeToFindings } from './axe.ts';
import { matchFindings, type MatchOptions } from './match.ts';
import { matchOptionsFor } from './metrics.ts';

export interface AgentRunInput {
  benchCase: BenchmarkCase;
  task: TaskSpec;
  repeatIndex: number;
}

/** Anything that can do a journey: the real agent, a scripted one, or a fake. */
export interface AgentUnderTest {
  provider: ProviderKind;
  model: string;
  run(input: AgentRunInput): Promise<JourneyResult>;
}

export interface AxeScanner {
  /** For the table, for example `axe-core 4.14.1`. */
  readonly name: string;
  scan(url: string): Promise<AxeViolationSummary[]>;
}

export type ProgressEvent =
  | { kind: 'agent'; caseId: string; model: string; repeatIndex: number; status: string }
  | { kind: 'axe'; caseId: string; violations: number }
  | { kind: 'error'; caseId: string; message: string };

export interface RunBenchmarkOptions {
  cases: readonly BenchmarkCase[];
  loadTask: (c: BenchmarkCase) => Promise<TaskSpec>;
  agents?: readonly AgentUnderTest[];
  /** Override the task's `repeats`. */
  repeats?: number;
  axe?: {
    scanner: AxeScanner;
    /** Which URL to scan. Default: the task's start URL. */
    pageUrl?: (c: BenchmarkCase, task: TaskSpec) => string;
  };
  /** Also score "agent + axe" rows (union of findings). Default true. */
  combine?: boolean;
  match?: MatchOptions;
  onProgress?: (e: ProgressEvent) => void;
}

export interface BenchmarkError {
  caseId: string;
  tool: 'agent' | 'axe' | 'task';
  model?: string;
  repeatIndex?: number;
  message: string;
}

export interface BenchmarkRunOutput {
  results: BenchmarkResult[];
  errors: BenchmarkError[];
  /** axe violations that map to no barrier type, per case (reported, not scored). */
  axeUnmapped: Record<string, AxeViolationSummary[]>;
}

/** Score a list of findings against a case. */
export function scoreFindings(
  c: BenchmarkCase,
  findings: readonly Finding[],
  options: MatchOptions,
): BenchmarkResult['match'] {
  const m = matchFindings(c.barriers, findings, options);
  return { tp: m.tp, fp: m.fp, fn: m.fn };
}

export function journeyToResult(
  c: BenchmarkCase,
  agent: Pick<AgentUnderTest, 'provider' | 'model'>,
  jr: JourneyResult,
  match: MatchOptions = {},
): BenchmarkResult {
  return {
    caseId: c.id,
    tool: 'agent',
    provider: agent.provider,
    model: agent.model,
    repeatIndex: jr.repeatIndex,
    status: jr.status,
    findings: jr.findings,
    match: scoreFindings(c, jr.findings, matchOptionsFor({ tool: 'agent' }, match)),
    steps: jr.steps.length,
    usage: jr.usage,
  };
}

function errorResult(
  c: BenchmarkCase,
  agent: Pick<AgentUnderTest, 'provider' | 'model'>,
  repeatIndex: number,
): BenchmarkResult {
  return {
    caseId: c.id,
    tool: 'agent',
    provider: agent.provider,
    model: agent.model,
    repeatIndex,
    status: 'error',
    findings: [],
    match: { tp: 0, fp: 0, fn: c.barriers.length },
    steps: 0,
    usage: EMPTY_USAGE,
  };
}

/**
 * "Agent + axe": the union of both tools' findings for the same case.
 * A barrier counts as found if either tool found it.
 */
export function combineWithAxe(
  c: BenchmarkCase,
  agentResult: BenchmarkResult,
  axeResult: BenchmarkResult,
  match: MatchOptions = {},
): BenchmarkResult {
  const a = matchFindings(c.barriers, agentResult.findings, matchOptionsFor(agentResult, match));
  const x = matchFindings(c.barriers, axeResult.findings, matchOptionsFor(axeResult, match));
  const found = c.barriers.filter((_, i) => a.barrierFound[i] || x.barrierFound[i]).length;
  return {
    ...agentResult,
    model: `${agentResult.model ?? 'agent'} + axe`,
    findings: [...agentResult.findings, ...axeResult.findings],
    match: { tp: found, fp: a.fp + x.fp, fn: c.barriers.length - found },
  };
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Run everything one by one (free tiers have rate limits, so no parallel calls). */
export async function runBenchmark(opts: RunBenchmarkOptions): Promise<BenchmarkRunOutput> {
  const out: BenchmarkRunOutput = { results: [], errors: [], axeUnmapped: {} };
  const progress = opts.onProgress ?? (() => undefined);
  const agents = opts.agents ?? [];
  const combined: BenchmarkResult[] = [];

  for (const c of opts.cases) {
    let task: TaskSpec;
    try {
      task = await opts.loadTask(c);
    } catch (err) {
      out.errors.push({ caseId: c.id, tool: 'task', message: message(err) });
      progress({ kind: 'error', caseId: c.id, message: message(err) });
      continue;
    }

    let axeResult: BenchmarkResult | undefined;
    if (opts.axe) {
      const url = opts.axe.pageUrl?.(c, task) ?? task.startUrl;
      try {
        const violations = await opts.axe.scanner.scan(url);
        const { findings, unmapped } = axeToFindings(violations);
        if (unmapped.length > 0) out.axeUnmapped[c.id] = unmapped;
        axeResult = {
          caseId: c.id,
          tool: 'axe',
          model: opts.axe.scanner.name,
          repeatIndex: 0,
          findings,
          match: scoreFindings(c, findings, matchOptionsFor({ tool: 'axe' }, opts.match)),
          steps: 0,
          usage: EMPTY_USAGE,
        };
        out.results.push(axeResult);
        progress({ kind: 'axe', caseId: c.id, violations: violations.length });
      } catch (err) {
        out.errors.push({ caseId: c.id, tool: 'axe', message: message(err) });
        progress({ kind: 'error', caseId: c.id, message: message(err) });
      }
    }

    const repeats = opts.repeats ?? task.repeats;
    for (const agent of agents) {
      for (let repeatIndex = 0; repeatIndex < repeats; repeatIndex += 1) {
        let result: BenchmarkResult;
        try {
          const jr = await agent.run({ benchCase: c, task, repeatIndex });
          result = journeyToResult(c, agent, { ...jr, repeatIndex }, opts.match);
          if (jr.status === 'error') {
            out.errors.push({
              caseId: c.id,
              tool: 'agent',
              model: agent.model,
              repeatIndex,
              message: jr.error ?? 'run ended with status error',
            });
          }
        } catch (err) {
          result = errorResult(c, agent, repeatIndex);
          out.errors.push({
            caseId: c.id,
            tool: 'agent',
            model: agent.model,
            repeatIndex,
            message: message(err),
          });
        }
        out.results.push(result);
        progress({
          kind: 'agent',
          caseId: c.id,
          model: agent.model,
          repeatIndex,
          status: result.status ?? 'unknown',
        });
        if (axeResult && opts.combine !== false) {
          combined.push(combineWithAxe(c, result, axeResult, opts.match));
        }
      }
    }
  }
  out.results.push(...combined);
  return out;
}
