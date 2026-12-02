/**
 * CLI program (owner: builder D). `main.ts` is the bin entry; this file builds the program
 * so it can be tested without spawning a process. Command handlers are injected, so tests
 * check argument parsing without running a browser or an LLM.
 */
import { Command, Option } from 'commander';
import { PROVIDER_KINDS } from '@earshot/core/types';
import { benchCommand, loadBenchModule } from './commands/bench.ts';
import { reportCommand } from './commands/report.ts';
import { runCommand } from './commands/run.ts';
import { loadCore, loadReportModule } from './core-loader.ts';
import {
  AGENT_KINDS,
  BENCH_AGENTS,
  FAIL_ON,
  REPORT_FORMATS,
  parseBenchOptions,
  parseReportOptions,
  parseRunOptions,
} from './options.ts';
import type { BenchOptions, ReportOptions, RunOptions } from './options.ts';

export const VERSION = '0.0.0';

export {
  CliUsageError,
  parseBenchOptions,
  parseReportOptions,
  parseRunOptions,
} from './options.ts';
export type { BenchOptions, ReportOptions, RunOptions } from './options.ts';
export { formatLeaderboard } from './commands/bench.ts';
export { buildReport, fallbackMarkdown, shouldFail } from './report-utils.ts';

/** What each command does once its options are parsed. Returns the exit code. */
export interface Handlers {
  run(opts: RunOptions): Promise<number>;
  report(opts: ReportOptions): Promise<number>;
  bench(opts: BenchOptions): Promise<number>;
}

const log = (line: string): void => {
  console.log(line);
};

export const defaultHandlers: Handlers = {
  async run(opts) {
    const outcome = await runCommand(opts, {
      loadCore,
      log: opts.json ? (l) => console.error(l) : log,
      now: () => new Date(),
      env: process.env,
      version: VERSION,
    });
    if (opts.json) {
      console.log(
        JSON.stringify({
          runJson: outcome.runJsonPath,
          reportMd: outcome.reportMdPath,
          failed: outcome.failed,
        }),
      );
    }
    return outcome.failed ? 1 : 0;
  },
  async report(opts) {
    await reportCommand(opts, { loadReportModule, log });
    return 0;
  },
  async bench(opts) {
    await benchCommand(opts, {
      loadBenchModule,
      loadProviders: () => import('@earshot/core/providers'),
      env: process.env,
      log,
      now: () => new Date(),
    });
    return 0;
  },
};

export function buildProgram(handlers: Handlers = defaultHandlers): Command {
  const program = new Command()
    .name('earshot')
    .description('Screen-reader journey agent. Triage, not certification.')
    .version(VERSION);

  const setExit = (code: number): void => {
    if (code !== 0) process.exitCode = code;
  };

  program
    .command('run')
    .description('Run task YAML files with the screen-reader agent')
    .argument('<tasks...>', 'task YAML files')
    .option('--base-url <url>', 'value for ${BASE_URL} in task files')
    .addOption(
      new Option('--agent <kind>', 'llm, or baseline (simple rules, no LLM, no cost)')
        .choices(AGENT_KINDS)
        .default('llm'),
    )
    .addOption(
      new Option('--provider <kind>', 'LLM provider (all free)')
        .choices(PROVIDER_KINDS.filter((k) => k !== 'fake' && k !== 'replay'))
        .default('ollama'),
    )
    .option('--model <id>', 'model id for the provider (default depends on the provider)')
    .option('--provider-base-url <url>', 'API base URL (Ollama or an OpenAI-compatible server)')
    .option('--api-key-env <NAME>', 'NAME of the env var that holds the API key')
    .option('--rpm <n>', 'max LLM requests per minute (free-tier rate limit)')
    .option('--replay', 'answer only from the response cache (no network, no cost)')
    .option('--cache-dir <dir>', 'response cache folder', '.earshot/cache/llm')
    .option('--max-steps <n>', 'step budget per run (overrides the task file)')
    .option('--max-minutes <n>', 'time budget per run in minutes')
    .option('--max-requests <n>', 'LLM request budget per run')
    .option('--max-tokens <n>', 'LLM token budget per run')
    .option('--repeats <n>', 'run each task this many times (1 to 10)')
    .option('--out <dir>', 'output folder', '.earshot/runs')
    .option('--headed', 'show the browser window')
    .addOption(new Option('--fail-on <when>', 'exit code 1 when').choices(FAIL_ON).default('never'))
    .option('--json', 'print the output paths as JSON on stdout (logs go to stderr)')
    .action(async (tasks: string[], raw: Record<string, unknown>) => {
      setExit(await handlers.run(parseRunOptions(tasks, raw)));
    });

  program
    .command('report')
    .description('Validate a run.json file and print it')
    .argument('<file>', 'run.json written by earshot run')
    .addOption(new Option('--format <fmt>', 'output format').choices(REPORT_FORMATS).default('md'))
    .option('--out <file>', 'write to this file instead of stdout')
    .action(async (file: string, raw: Record<string, unknown>) => {
      setExit(await handlers.report(parseReportOptions(file, raw)));
    });

  program
    .command('bench')
    .description(
      'Run the benchmark over the fixture site (--agent, --axe), or score results (--cases, --results)',
    )
    .addOption(
      new Option(
        '--agent <name>',
        'agent to run: baseline (no LLM), llm, or oracle (pipeline check)',
      )
        .choices(BENCH_AGENTS)
        .argParser((value: string, previous: string[] | undefined) => [...(previous ?? []), value]),
    )
    .option('--axe', 'also run the axe-core baseline')
    .option('--repeats <n>', 'repeats per case (default: from the task files)')
    .option(
      '--filter <word>',
      'only cases whose id contains this word (can repeat)',
      (value: string, previous: string[] | undefined) => [...(previous ?? []), value],
    )
    .option('--base-url <url>', 'use a running fixture site instead of starting one')
    .addOption(
      new Option('--provider <kind>', 'with --agent llm: LLM provider (all free)')
        .choices(PROVIDER_KINDS.filter((k) => k !== 'fake' && k !== 'replay'))
        .default('ollama'),
    )
    .option('--model <id>', 'with --agent llm: model id')
    .option('--provider-base-url <url>', 'with --agent llm: API base URL')
    .option('--api-key-env <NAME>', 'with --agent llm: NAME of the env var with the API key')
    .option('--rpm <n>', 'with --agent llm: max requests per minute')
    .option('--replay', 'with --agent llm: answer only from the response cache')
    .option('--cache-dir <dir>', 'with --agent llm: response cache folder', '.earshot/cache/llm')
    .option('--cases <file>', 'score mode: benchmark cases (JSON array or JSONL)')
    .option('--results <file>', 'score mode: benchmark results (JSON array or JSONL)')
    .option(
      '--out <path>',
      'run mode: output folder (default .earshot/bench); score mode: leaderboard JSON file',
    )
    .option('--json', 'print JSON instead of a table')
    .action(async (raw: Record<string, unknown>) => {
      setExit(await handlers.bench(parseBenchOptions(raw)));
    });

  return program;
}
