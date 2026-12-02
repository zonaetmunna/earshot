/** `earshot run`: run task files with the screen-reader agent and write run.json + report.md. */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type {
  Diagnoser,
  JourneyReport,
  JourneyResult,
  JourneySession,
  ProviderConfig,
  Report,
  TaskSpec,
} from '@earshot/core/types';
import type { CoreModules } from '../core-loader.ts';
import { errorResult, fallbackJourneyReport, isNotImplemented } from '../journey-fallback.ts';
import { BASELINE_MODEL, BASELINE_PROVIDER, DEFAULT_BASE_URL_ENV } from '../options.ts';
import type { LlmChoice, RunOptions } from '../options.ts';
import { buildReport, shouldFail, summaryLines } from '../report-utils.ts';
import { renderReportMarkdown } from './report.ts';

export interface RunDeps {
  loadCore: () => Promise<CoreModules>;
  log: (line: string) => void;
  now: () => Date;
  env: NodeJS.ProcessEnv;
  version: string;
}

export interface RunOutcome {
  report: Report;
  runJsonPath: string;
  reportMdPath: string;
  failed: boolean;
}

/** Map CLI options to the provider config builder B's `createProvider` takes. */
export function toProviderConfig(
  opts: LlmChoice & { agent?: RunOptions['agent'] },
  env: NodeJS.ProcessEnv,
): ProviderConfig {
  if (opts.agent === 'baseline') return { kind: BASELINE_PROVIDER, model: BASELINE_MODEL };
  const config: ProviderConfig = {
    kind: opts.replay ? 'replay' : opts.provider,
    model: opts.model,
  };
  const baseUrlEnv = DEFAULT_BASE_URL_ENV[opts.provider];
  const baseUrl = opts.providerBaseUrl ?? (baseUrlEnv ? env[baseUrlEnv] : undefined);
  if (baseUrl) config.baseUrl = baseUrl;
  if (opts.apiKeyEnv && !opts.replay) config.apiKeyEnv = opts.apiKeyEnv;
  if (opts.rpm !== undefined) config.rpm = opts.rpm;
  return config;
}

/** Apply --max-* and --repeats on top of what the task file says. */
export function applyOverrides(task: TaskSpec, opts: RunOptions): TaskSpec {
  const budget = { ...task.budget, ...opts.budget };
  return { ...task, budget, maxSteps: budget.maxSteps, repeats: opts.repeats ?? task.repeats };
}

/** Folder name for one run, safe on every OS: 2026-12-02T10-30-00-000Z. */
export function runFolderName(now: Date): string {
  return now.toISOString().replaceAll(':', '-').replace('.', '-');
}

/** Open a session, with the post-failure diagnoser when the runner offers one. */
async function openSession(
  core: CoreModules,
  task: TaskSpec,
  headless: boolean,
): Promise<{ session: JourneySession; diagnoser?: Diagnoser }> {
  if (core.runner.createDiagnosedSession) {
    return core.runner.createDiagnosedSession({ task, headless });
  }
  return { session: await core.runner.createJourneySession({ task, headless }) };
}

async function runOneTask(
  core: CoreModules,
  task: TaskSpec,
  opts: RunOptions,
  config: ProviderConfig,
  deps: Pick<RunDeps, 'env' | 'log'>,
): Promise<JourneyReport> {
  const log = deps.log;
  const BaselineAgent = core.agent.BaselineAgent;
  if (opts.agent === 'baseline' && !BaselineAgent) {
    throw new Error('This build of @earshot/core has no BaselineAgent.');
  }
  const provider =
    opts.agent === 'baseline'
      ? undefined
      : core.providers.createProvider(config, { cacheDir: opts.cacheDir, env: deps.env });
  const runs: JourneyResult[] = [];
  for (let repeatIndex = 0; repeatIndex < task.repeats; repeatIndex++) {
    log(`- ${task.id}: run ${repeatIndex + 1} of ${task.repeats}`);
    const startedAt = new Date();
    let session: JourneySession | undefined;
    try {
      const opened = await openSession(core, task, !opts.headed);
      session = opened.session;
      runs.push(
        await core.agent.runJourney({
          task,
          session,
          repeatIndex,
          ...(provider ? { provider } : {}),
          // A fresh baseline per run: it keeps state between steps.
          ...(BaselineAgent && opts.agent === 'baseline' ? { policy: new BaselineAgent() } : {}),
          ...(opened.diagnoser ? { diagnoser: opened.diagnoser } : {}),
        }),
      );
    } catch (error) {
      log(`  error: ${error instanceof Error ? error.message : String(error)}`);
      runs.push(
        errorResult({
          task,
          repeatIndex,
          provider: config.kind,
          model: config.model,
          startedAt,
          error,
        }),
      );
    } finally {
      await session?.close();
    }
  }
  try {
    return core.report.buildJourneyReport(runs, { goal: task.goal });
  } catch (err) {
    if (!isNotImplemented(err)) throw err;
    return fallbackJourneyReport(task.goal, runs);
  }
}

export async function runCommand(opts: RunOptions, deps: RunDeps): Promise<RunOutcome> {
  // Task files use ${BASE_URL}; the runner's loader expands env values.
  if (opts.baseUrl) deps.env.BASE_URL = opts.baseUrl;
  const core = await deps.loadCore();
  const config = toProviderConfig(opts, deps.env);
  const who =
    opts.agent === 'baseline'
      ? 'baseline rule agent (no LLM)'
      : `provider ${config.kind}, model ${config.model}`;
  deps.log(`Earshot: ${opts.tasks.length} task file(s), ${who}`);

  const journeys: JourneyReport[] = [];
  for (const file of opts.tasks) {
    const task = applyOverrides(await core.runner.loadTaskFile(file), opts);
    journeys.push(await runOneTask(core, task, opts, config, deps));
  }

  const now = deps.now();
  const report = buildReport({
    journeys,
    provider: config.kind,
    model: config.model,
    version: deps.version,
    now,
  });
  const dir = join(opts.out, runFolderName(now));
  await mkdir(dir, { recursive: true });
  const runJsonPath = join(dir, 'run.json');
  const reportMdPath = join(dir, 'report.md');
  await writeFile(runJsonPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  await writeFile(reportMdPath, renderReportMarkdown(core.report, report), 'utf8');

  const failed = shouldFail(report, opts.failOn);
  deps.log('');
  for (const line of summaryLines(report)) deps.log(line);
  deps.log('');
  deps.log(`Wrote ${runJsonPath} and ${reportMdPath}`);
  return { report, runJsonPath, reportMdPath, failed };
}
