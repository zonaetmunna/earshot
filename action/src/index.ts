/**
 * GitHub Action entry (owner: builder D).
 * Reads inputs, runs the Earshot CLI on the task files, posts or updates ONE sticky PR
 * comment, writes the job summary and outputs, and fails the job only if `fail-on` says so.
 * Default provider: GitHub Models with the workflow's GITHUB_TOKEN (free).
 */
import { spawn } from 'node:child_process';
import { appendFile, glob, readFile } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ReportSchema } from '@earshot/core/types';
import type { Report } from '@earshot/core/types';
import { formatErrorComment, formatPrComment, stickyMarker } from './comment.ts';
import { createGitHubClient, pullRequestNumber } from './github.ts';
import { readInputs } from './inputs.ts';
import type { ActionInputs, FailOn } from './inputs.ts';

export { formatErrorComment, formatPrComment, stickyMarker } from './comment.ts';
export { createGitHubClient, pullRequestNumber } from './github.ts';
export { readInputs } from './inputs.ts';

/** Env var the CLI reads the API key from. The key never appears on a command line. */
const API_KEY_ENV = 'EARSHOT_API_KEY';

export function shouldFail(report: Report, failOn: FailOn): boolean {
  if (failOn === 'never') return false;
  if (failOn === 'blocker')
    return report.journeys.some((j) => j.verdict === 'stuck' || j.verdict === 'error');
  return report.journeys.some((j) => j.verdict !== 'completed' || j.findings.length > 0);
}

/** Build the CLI arguments for `earshot run`. Pure, so it is easy to test. */
export function cliArgs(inputs: ActionInputs, files: string[], outDir: string): string[] {
  const args = ['run', ...files, '--base-url', inputs.baseUrl];
  if (inputs.agent === 'baseline') args.push('--agent', 'baseline');
  else args.push('--provider', inputs.provider);
  args.push('--out', outDir, '--json', '--fail-on', 'never');
  if (inputs.model) args.push('--model', inputs.model);
  if (inputs.providerBaseUrl) args.push('--provider-base-url', inputs.providerBaseUrl);
  if (inputs.apiKey) args.push('--api-key-env', API_KEY_ENV);
  if (inputs.replay) args.push('--replay');
  if (inputs.maxSteps) args.push('--max-steps', String(inputs.maxSteps));
  if (inputs.maxRequests) args.push('--max-requests', String(inputs.maxRequests));
  if (inputs.repeats) args.push('--repeats', String(inputs.repeats));
  return args;
}

/** Env for the CLI process: secrets go here, never into argv. */
export function cliEnv(inputs: ActionInputs, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = { ...env };
  if (inputs.apiKey) out[API_KEY_ENV] = inputs.apiKey;
  // GitHub Models reads GITHUB_TOKEN (the CLI's default key env for that provider).
  if (inputs.githubToken && !out.GITHUB_TOKEN) out.GITHUB_TOKEN = inputs.githubToken;
  return out;
}

export async function expandTasks(patterns: string[], cwd: string): Promise<string[]> {
  const files = new Set<string>();
  for (const pattern of patterns) {
    for await (const f of glob(pattern, { cwd })) files.add(isAbsolute(f) ? f : join(cwd, f));
  }
  return [...files].sort();
}

interface CliOutput {
  runJson: string;
  reportMd: string;
  failed: boolean;
}

function runCli(
  cliPath: string,
  args: string[],
  env: NodeJS.ProcessEnv,
  cwd: string,
): Promise<CliOutput> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [cliPath, ...args], {
      env,
      cwd,
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    let stdout = '';
    child.stdout.setEncoding('utf8').on('data', (d: string) => (stdout += d));
    child.on('error', reject);
    child.on('close', (code) => {
      const last = stdout.trim().split('\n').at(-1) ?? '';
      try {
        resolvePromise(JSON.parse(last) as CliOutput);
      } catch {
        reject(
          new Error(`earshot run failed (exit code ${code ?? 'unknown'}). See the log above.`),
        );
      }
    });
  });
}

async function writeOutputs(env: NodeJS.ProcessEnv, values: Record<string, string>): Promise<void> {
  if (!env.GITHUB_OUTPUT) return;
  const lines = Object.entries(values).map(([k, v]) => `${k}=${v.replace(/\r?\n/g, ' ')}`);
  await appendFile(env.GITHUB_OUTPUT, `${lines.join('\n')}\n`, 'utf8');
}

async function readEvent(env: NodeJS.ProcessEnv): Promise<unknown> {
  if (!env.GITHUB_EVENT_PATH) return undefined;
  try {
    return JSON.parse(await readFile(env.GITHUB_EVENT_PATH, 'utf8')) as unknown;
  } catch {
    return undefined;
  }
}

function workflowRunUrl(env: NodeJS.ProcessEnv): string | undefined {
  const { GITHUB_SERVER_URL: server, GITHUB_REPOSITORY: repo, GITHUB_RUN_ID: id } = env;
  return server && repo && id ? `${server}/${repo}/actions/runs/${id}` : undefined;
}

async function postComment(
  inputs: ActionInputs,
  env: NodeJS.ProcessEnv,
  body: string,
): Promise<string | undefined> {
  const issue = pullRequestNumber(await readEvent(env));
  if (!inputs.comment || issue === undefined) return undefined;
  if (!inputs.githubToken || !env.GITHUB_REPOSITORY) {
    console.warn('No github-token or repository: skipping the PR comment.');
    return undefined;
  }
  const client = createGitHubClient({
    token: inputs.githubToken,
    repository: env.GITHUB_REPOSITORY,
    ...(env.GITHUB_API_URL ? { apiUrl: env.GITHUB_API_URL } : {}),
  });
  const res = await client.upsertStickyComment(issue, stickyMarker(inputs.commentId), body);
  console.log(`PR comment ${res.action}: ${res.url}`);
  return res.url;
}

/** Run the whole action. Returns the process exit code. */
export async function run(env: NodeJS.ProcessEnv = process.env): Promise<number> {
  const inputs = readInputs(env);
  const workspace = env.GITHUB_WORKSPACE ?? process.cwd();
  const detailsUrl = inputs.detailsUrl ?? workflowRunUrl(env);
  const commentOpts = { commentId: inputs.commentId, ...(detailsUrl ? { detailsUrl } : {}) };

  try {
    const files = await expandTasks(inputs.tasks, workspace);
    if (files.length === 0) throw new Error(`No task files match: ${inputs.tasks.join(' ')}`);
    const cliPath =
      env.EARSHOT_CLI ?? fileURLToPath(new URL('../../packages/cli/src/main.ts', import.meta.url));
    const outDir = resolve(workspace, '.earshot/runs');
    const out = await runCli(
      cliPath,
      cliArgs(inputs, files, outDir),
      cliEnv(inputs, env),
      workspace,
    );

    const report = ReportSchema.parse(JSON.parse(await readFile(out.runJson, 'utf8')));
    const body = formatPrComment(report, commentOpts);
    if (env.GITHUB_STEP_SUMMARY) await appendFile(env.GITHUB_STEP_SUMMARY, body, 'utf8');
    const commentUrl = await postComment(inputs, env, body);
    const failed = shouldFail(report, inputs.failOn);
    await writeOutputs(env, {
      'report-path': out.runJson,
      'report-dir': resolve(out.runJson, '..'),
      journeys: String(report.journeys.length),
      'not-completed': String(report.journeys.filter((j) => j.verdict !== 'completed').length),
      failed: String(failed),
      'comment-url': commentUrl ?? '',
    });
    if (failed) console.error(`Earshot: failing the job because fail-on is "${inputs.failOn}".`);
    return failed ? 1 : 0;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(message);
    try {
      await postComment(inputs, env, formatErrorComment(message, commentOpts));
    } catch (commentErr) {
      console.error(`Could not post the error comment: ${String(commentErr)}`);
    }
    return 1;
  }
}
