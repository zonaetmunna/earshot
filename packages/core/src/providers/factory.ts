import type { LlmProvider, ProviderConfig, ProviderKind, ResponseCache } from '../types.ts';
import { FileResponseCache } from './cache.ts';
import { CachedProvider, ReplayProvider, type CacheMode } from './cached-provider.ts';
import type { Clock } from './clock.ts';
import { GeminiProvider } from './gemini.ts';
import type { FetchLike } from './http.ts';
import { LedgerProvider, type DailyLimit, type UsageLedger } from './ledger.ts';
import { RateLimitedProvider, type RetryOptions } from './rate-limit.ts';
import { ScriptedProvider, type ScriptFn, type ScriptStep } from './scripted.ts';
import { OpenAiCompatibleProvider } from './openai-compatible.ts';

/** Default cache folder (relative to the working directory). */
export const DEFAULT_CACHE_DIR = '.earshot/cache/llm';

interface ProviderDefaults {
  baseUrl?: string;
  baseUrlEnv?: string;
  apiKeyEnv?: string;
  keyRequired: boolean;
  rpm?: number;
}

/**
 * Free-tier defaults. Limits change often: these rpm values are safe guesses, not promises.
 * Override with `ProviderConfig.rpm`.
 */
export const PROVIDER_DEFAULTS: Readonly<Record<ProviderKind, ProviderDefaults>> = {
  ollama: {
    baseUrl: 'http://localhost:11434/v1',
    baseUrlEnv: 'OLLAMA_BASE_URL',
    keyRequired: false,
  },
  groq: {
    baseUrl: 'https://api.groq.com/openai/v1',
    apiKeyEnv: 'GROQ_API_KEY',
    keyRequired: true,
    rpm: 30,
  },
  'github-models': {
    baseUrl: 'https://models.github.ai/inference',
    apiKeyEnv: 'GITHUB_TOKEN',
    keyRequired: true,
    rpm: 10,
  },
  gemini: { apiKeyEnv: 'GEMINI_API_KEY', keyRequired: true, rpm: 10 },
  'openai-compatible': {
    baseUrlEnv: 'OPENAI_COMPAT_BASE_URL',
    apiKeyEnv: 'OPENAI_COMPAT_API_KEY',
    keyRequired: false,
  },
  fake: { keyRequired: false },
  replay: { keyRequired: false },
};

export interface CreateProviderOptions {
  /** Environment to read keys and URLs from. Default `process.env`. */
  env?: Readonly<Record<string, string | undefined>>;
  /**
   * Response cache. Default: a `FileResponseCache` in `cacheDir`.
   * `false` turns it off (not allowed for `replay`).
   */
  cache?: ResponseCache | false;
  cacheDir?: string;
  /** Default `record`. */
  cacheMode?: CacheMode;
  /** Script for the `fake` provider. Required for kind `fake`. */
  script?: readonly ScriptStep[] | ScriptFn;
  ledger?: UsageLedger;
  dailyLimit?: DailyLimit;
  retry?: RetryOptions;
  clock?: Clock;
  fetch?: FetchLike;
  timeoutMs?: number;
}

function readKey(
  config: ProviderConfig,
  d: ProviderDefaults,
  env: CreateProviderOptions['env'],
): string | undefined {
  const name = config.apiKeyEnv ?? d.apiKeyEnv;
  if (name === undefined) return undefined;
  const value = env?.[name];
  if ((value === undefined || value === '') && d.keyRequired) {
    throw new Error(
      `providers: ${config.kind} needs an API key in the env var ${name}. ` +
        'Get a free key (no credit card) and put it in .env.',
    );
  }
  return value === '' ? undefined : value;
}

/** Ollama's native URL (`http://localhost:11434`) needs `/v1` for the OpenAI API. */
function normaliseOllamaUrl(url: string): string {
  const trimmed = url.replace(/\/+$/, '');
  return trimmed.endsWith('/v1') ? trimmed : `${trimmed}/v1`;
}

function createNetworkProvider(config: ProviderConfig, opts: CreateProviderOptions): LlmProvider {
  const d = PROVIDER_DEFAULTS[config.kind];
  const env = opts.env ?? process.env;
  const apiKey = readKey(config, d, env);
  const common = {
    ...(opts.fetch ? { fetch: opts.fetch } : {}),
    ...(opts.timeoutMs !== undefined ? { timeoutMs: opts.timeoutMs } : {}),
  };
  if (config.kind === 'gemini') {
    if (apiKey === undefined) throw new Error('providers: gemini needs an API key');
    return new GeminiProvider({
      model: config.model,
      apiKey,
      ...(config.baseUrl ? { baseUrl: config.baseUrl } : {}),
      ...common,
    });
  }
  let baseUrl = config.baseUrl ?? (d.baseUrlEnv ? env[d.baseUrlEnv] : undefined) ?? d.baseUrl;
  if (baseUrl === undefined || baseUrl === '') {
    throw new Error(
      `providers: ${config.kind} needs a base URL (config.baseUrl or env ${d.baseUrlEnv ?? '-'})`,
    );
  }
  if (config.kind === 'ollama') baseUrl = normaliseOllamaUrl(baseUrl);
  return new OpenAiCompatibleProvider({
    kind: config.kind,
    model: config.model,
    baseUrl,
    ...(apiKey !== undefined ? { apiKey } : {}),
    ...common,
  });
}

/**
 * Build a provider from config. Network providers are wrapped like this:
 * cache (outside, so cached answers cost nothing) -> daily ledger -> rpm limit + 429 backoff -> HTTP.
 */
export function createProvider(
  config: ProviderConfig,
  opts: CreateProviderOptions = {},
): LlmProvider {
  if (config.model.trim() === '') throw new Error('providers: model must not be empty');
  const cache =
    opts.cache === false
      ? undefined
      : (opts.cache ?? new FileResponseCache(opts.cacheDir ?? DEFAULT_CACHE_DIR));

  if (config.kind === 'replay') {
    if (!cache) throw new Error('providers: replay needs a response cache');
    return new ReplayProvider(config.model, cache);
  }
  if (config.kind === 'fake') {
    if (!opts.script) throw new Error('providers: fake needs a script (opts.script)');
    // The fake provider is for tests: no cache, so a test never depends on files on disk.
    return new ScriptedProvider(opts.script, config.model);
  }

  let p: LlmProvider = createNetworkProvider(config, opts);
  const rpm = config.rpm ?? PROVIDER_DEFAULTS[config.kind].rpm;
  p = new RateLimitedProvider(p, {
    ...(rpm !== undefined ? { rpm } : {}),
    ...(opts.retry ? { retry: opts.retry } : {}),
    ...(opts.clock ? { clock: opts.clock } : {}),
  });
  if (opts.ledger) p = new LedgerProvider(p, opts.ledger, opts.dailyLimit);
  if (cache) p = new CachedProvider(p, cache, opts.cacheMode ?? 'record');
  return p;
}
