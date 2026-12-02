/**
 * Typed options for every CLI command. Commander gives us loose strings; these zod
 * schemas turn them into checked, typed objects (and give clear error messages).
 */
import { z } from 'zod';
import { PROVIDER_KINDS } from '@earshot/core/types';
import type { ProviderKind } from '@earshot/core/types';

export const FAIL_ON = ['blocker', 'any', 'never'] as const;
export type FailOn = (typeof FAIL_ON)[number];

/** `llm` asks a model; `baseline` uses simple rules and no LLM at all. */
export const AGENT_KINDS = ['llm', 'baseline'] as const;
export type AgentKind = (typeof AGENT_KINDS)[number];

/** Provider and model names recorded for the rule-based baseline agent. */
export const BASELINE_PROVIDER = 'fake';
export { BASELINE_MODEL } from '@earshot/core/types';
/** Default model per provider. All are free (local or free tier). Override with --model. */
export const DEFAULT_MODELS: Readonly<Record<ProviderKind, string>> = {
  ollama: 'qwen3:4b-instruct',
  gemini: 'gemini-2.5-flash',
  'github-models': 'openai/gpt-4.1-mini',
  groq: 'llama-3.3-70b-versatile',
  'openai-compatible': 'default',
  fake: 'fake-scripted',
  replay: 'replay',
};

/** Env var that holds the API key, per provider. We store the NAME, never the key. */
export const DEFAULT_API_KEY_ENV: Readonly<Partial<Record<ProviderKind, string>>> = {
  gemini: 'GEMINI_API_KEY',
  'github-models': 'GITHUB_TOKEN',
  groq: 'GROQ_API_KEY',
  'openai-compatible': 'OPENAI_COMPAT_API_KEY',
};

/** Env var that holds the base URL, per provider (only where it changes per user). */
export const DEFAULT_BASE_URL_ENV: Readonly<Partial<Record<ProviderKind, string>>> = {
  ollama: 'OLLAMA_BASE_URL',
  'openai-compatible': 'OPENAI_COMPAT_BASE_URL',
};

/** Commander passes numbers as strings. Accept "12" and reject "12abc" or "-1". */
const positiveInt = (flag: string) =>
  z
    .string()
    .regex(/^\d+$/, `${flag} must be a whole number`)
    .transform(Number)
    .refine((n) => n > 0, `${flag} must be greater than 0`);

const positiveNumber = (flag: string) =>
  z
    .string()
    .regex(/^\d+(\.\d+)?$/, `${flag} must be a number`)
    .transform(Number)
    .refine((n) => n > 0, `${flag} must be greater than 0`);

const providerKind = z.enum(PROVIDER_KINDS, {
  error: () => `--provider must be one of: ${PROVIDER_KINDS.join(', ')}`,
});

const failOn = z.enum(FAIL_ON, {
  error: () => `--fail-on must be one of: ${FAIL_ON.join(', ')}`,
});

/** Raw options for `earshot run`, as commander gives them. */
const RawRunOptionsSchema = z.object({
  agent: z
    .enum(AGENT_KINDS, { error: () => `--agent must be one of: ${AGENT_KINDS.join(', ')}` })
    .default('llm'),
  baseUrl: z
    .url({ error: '--base-url must be a full URL, for example http://localhost:3000' })
    .optional(),
  provider: providerKind.default('ollama'),
  model: z.string().min(1).optional(),
  providerBaseUrl: z.url({ error: '--provider-base-url must be a full URL' }).optional(),
  apiKeyEnv: z
    .string()
    .regex(/^[A-Z_][A-Z0-9_]*$/, '--api-key-env must be an env var NAME, like GROQ_API_KEY')
    .optional(),
  rpm: positiveInt('--rpm').optional(),
  replay: z.boolean().default(false),
  cacheDir: z.string().min(1).default('.earshot/cache/llm'),
  maxSteps: positiveInt('--max-steps').optional(),
  maxMinutes: positiveNumber('--max-minutes').optional(),
  maxRequests: positiveInt('--max-requests').optional(),
  maxTokens: positiveInt('--max-tokens').optional(),
  repeats: positiveInt('--repeats')
    .refine((n) => n <= 10, '--repeats must be 10 or less')
    .optional(),
  out: z.string().min(1).default('.earshot/runs'),
  headed: z.boolean().default(false),
  failOn: failOn.default('never'),
  json: z.boolean().default(false),
});

export interface BudgetOverrides {
  maxSteps?: number;
  maxMinutes?: number;
  maxRequests?: number;
  maxTokens?: number;
}

export interface RunOptions {
  tasks: string[];
  /** `baseline` runs the rule-based agent: no LLM, no requests, no cost. */
  agent: AgentKind;
  baseUrl?: string;
  provider: ProviderKind;
  model: string;
  providerBaseUrl?: string;
  apiKeyEnv?: string;
  rpm?: number;
  /** Answer only from the response cache. No network, no cost. */
  replay: boolean;
  cacheDir: string;
  budget: BudgetOverrides;
  repeats?: number;
  out: string;
  headed: boolean;
  failOn: FailOn;
  /** Print the run.json path and summary as JSON on stdout (for the GitHub Action). */
  json: boolean;
}

/** Turn a zod error into one readable line per problem. */
export function formatZodError(err: z.ZodError): string {
  return err.issues.map((i) => i.message).join('\n');
}

export class CliUsageError extends Error {
  override readonly name = 'CliUsageError';
}

function parseOrThrow<S extends z.ZodType>(schema: S, raw: unknown): z.output<S> {
  const res = schema.safeParse(raw);
  if (!res.success) throw new CliUsageError(formatZodError(res.error));
  return res.data;
}

/** Drop keys whose value is undefined (we use exactOptionalPropertyTypes). */
type Loose<T> = { [K in keyof T]-?: T[K] | undefined };

function compact<T extends object>(obj: Loose<T>): T {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as T;
}

export function parseRunOptions(tasks: string[], raw: Record<string, unknown>): RunOptions {
  if (tasks.length === 0) throw new CliUsageError('Give at least one task YAML file.');
  const o = parseOrThrow(RawRunOptionsSchema, raw);
  if (o.provider === 'fake') {
    throw new CliUsageError(
      '--provider fake is for tests only. Use --replay to run without a network.',
    );
  }
  const budget = compact<BudgetOverrides>({
    maxSteps: o.maxSteps,
    maxMinutes: o.maxMinutes,
    maxRequests: o.maxRequests,
    maxTokens: o.maxTokens,
  });
  return compact<RunOptions>({
    tasks,
    agent: o.agent,
    baseUrl: o.baseUrl,
    provider: o.provider,
    model: o.model ?? DEFAULT_MODELS[o.provider],
    providerBaseUrl: o.providerBaseUrl,
    apiKeyEnv: o.apiKeyEnv ?? DEFAULT_API_KEY_ENV[o.provider],
    rpm: o.rpm,
    replay: o.replay,
    cacheDir: o.cacheDir,
    budget,
    repeats: o.repeats,
    out: o.out,
    headed: o.headed,
    failOn: o.failOn,
    json: o.json,
  });
}

export const REPORT_FORMATS = ['md', 'json', 'summary'] as const;
export type ReportFormat = (typeof REPORT_FORMATS)[number];

export interface ReportOptions {
  file: string;
  format: ReportFormat;
  out?: string;
}

const RawReportOptionsSchema = z.object({
  format: z
    .enum(REPORT_FORMATS, { error: () => `--format must be one of: ${REPORT_FORMATS.join(', ')}` })
    .default('md'),
  out: z.string().min(1).optional(),
});

export function parseReportOptions(file: string, raw: Record<string, unknown>): ReportOptions {
  const o = parseOrThrow(RawReportOptionsSchema, raw);
  return compact<ReportOptions>({ file, format: o.format, out: o.out });
}

/** Agents `earshot bench` can run by name. */
export const BENCH_AGENTS = ['baseline', 'oracle', 'llm'] as const;
export type BenchAgent = (typeof BENCH_AGENTS)[number];

/** Score results that already exist. */
export interface BenchScoreOptions {
  mode: 'score';
  cases: string;
  results: string;
  /** Leaderboard JSON file for the dashboard. */
  out?: string;
  json: boolean;
}

/** Which LLM to use (for `earshot run`, and for `earshot bench --agent llm`). */
export interface LlmChoice {
  provider: ProviderKind;
  model: string;
  providerBaseUrl?: string;
  apiKeyEnv?: string;
  rpm?: number;
  /** Answer only from the response cache. No network, no cost. */
  replay: boolean;
  cacheDir: string;
}

/** Run the benchmark over the fixture site, then score it. */
export interface BenchRunOptions {
  mode: 'run';
  agents: BenchAgent[];
  /** Set when `agents` has `llm`. */
  llm?: LlmChoice;
  axe: boolean;
  repeats?: number;
  filter: string[];
  baseUrl?: string;
  /** Output folder for results.json, RESULTS.md and leaderboard.json. */
  out: string;
  json: boolean;
}

export type BenchOptions = BenchScoreOptions | BenchRunOptions;

const RawBenchOptionsSchema = z.object({
  cases: z.string().min(1).optional(),
  results: z.string().min(1).optional(),
  agent: z
    .array(
      z.enum(BENCH_AGENTS, {
        error: () => `--agent must be one of: ${BENCH_AGENTS.join(', ')}`,
      }),
    )
    .default([]),
  axe: z.boolean().default(false),
  repeats: positiveInt('--repeats')
    .refine((n) => n <= 10, '--repeats must be 10 or less')
    .optional(),
  filter: z.array(z.string().min(1)).default([]),
  baseUrl: z
    .url({ error: '--base-url must be a full URL, for example http://localhost:4173' })
    .optional(),
  out: z.string().min(1).optional(),
  json: z.boolean().default(false),
  provider: providerKind.default('ollama'),
  model: z.string().min(1).optional(),
  providerBaseUrl: z.url({ error: '--provider-base-url must be a full URL' }).optional(),
  apiKeyEnv: z
    .string()
    .regex(/^[A-Z_][A-Z0-9_]*$/, '--api-key-env must be an env var NAME, like GROQ_API_KEY')
    .optional(),
  rpm: positiveInt('--rpm').optional(),
  replay: z.boolean().default(false),
  cacheDir: z.string().min(1).default('.earshot/cache/llm'),
});

/** Fill in the default model and key env var for a provider. */
function llmChoice(o: {
  provider: ProviderKind;
  model?: string | undefined;
  providerBaseUrl?: string | undefined;
  apiKeyEnv?: string | undefined;
  rpm?: number | undefined;
  replay: boolean;
  cacheDir: string;
}): LlmChoice {
  if (o.provider === 'fake') {
    throw new CliUsageError(
      '--provider fake is for tests only. Use --replay to run without a network.',
    );
  }
  return compact<LlmChoice>({
    provider: o.provider,
    model: o.model ?? DEFAULT_MODELS[o.provider],
    providerBaseUrl: o.providerBaseUrl,
    apiKeyEnv: o.apiKeyEnv ?? DEFAULT_API_KEY_ENV[o.provider],
    rpm: o.rpm,
    replay: o.replay,
    cacheDir: o.cacheDir,
  });
}

export function parseBenchOptions(raw: Record<string, unknown>): BenchOptions {
  const o = parseOrThrow(RawBenchOptionsSchema, raw);
  const scoring = o.cases !== undefined || o.results !== undefined;
  const running = o.agent.length > 0 || o.axe;
  if (scoring && running) {
    throw new CliUsageError(
      'Use --cases and --results to score, or --agent / --axe to run. Not both.',
    );
  }
  if (scoring) {
    if (o.cases === undefined) throw new CliUsageError('--cases is required');
    if (o.results === undefined) throw new CliUsageError('--results is required');
    return compact<BenchScoreOptions>({
      mode: 'score',
      cases: o.cases,
      results: o.results,
      out: o.out,
      json: o.json,
    });
  }
  if (!running) {
    throw new CliUsageError(
      'Nothing to do. Run the benchmark with --agent baseline (and/or --axe), or score results with --cases and --results.',
    );
  }
  return compact<BenchRunOptions>({
    mode: 'run',
    agents: o.agent,
    llm: o.agent.includes('llm') ? llmChoice(o) : undefined,
    axe: o.axe,
    repeats: o.repeats,
    filter: o.filter,
    baseUrl: o.baseUrl,
    out: o.out ?? '.earshot/bench',
    json: o.json,
  });
}
