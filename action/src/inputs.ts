/**
 * Action inputs. The composite action passes each input as an env var
 * `INPUT_<NAME>` (upper case, `-` becomes `_`), so this file has no dependency on
 * @actions/core and is easy to test.
 */
import { PROVIDER_KINDS } from '@earshot/core/types';
import type { ProviderKind } from '@earshot/core/types';

export const FAIL_ON = ['blocker', 'any', 'never'] as const;
/** `baseline` runs the rule-based agent: no LLM, no key, no requests. */
export const AGENTS = ['llm', 'baseline'] as const;
export type AgentKind = (typeof AGENTS)[number];
export type FailOn = (typeof FAIL_ON)[number];

export interface ActionInputs {
  baseUrl: string;
  /** Glob patterns, one per line or separated by spaces. */
  tasks: string[];
  agent: AgentKind;
  provider: ProviderKind;
  model?: string;
  providerBaseUrl?: string;
  /** A secret. Passed to the CLI through an env var, never on the command line. */
  apiKey?: string;
  githubToken?: string;
  replay: boolean;
  maxSteps?: number;
  maxRequests?: number;
  repeats?: number;
  failOn: FailOn;
  comment: boolean;
  /** Lets one PR have several sticky comments (one per workflow), if needed. */
  commentId: string;
  detailsUrl?: string;
}

export class InputError extends Error {
  override readonly name = 'InputError';
}

export function inputEnvName(name: string): string {
  return `INPUT_${name.replaceAll('-', '_').replaceAll(' ', '_').toUpperCase()}`;
}

function get(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const v = env[inputEnvName(name)]?.trim();
  return v === '' ? undefined : v;
}

function bool(env: NodeJS.ProcessEnv, name: string, fallback: boolean): boolean {
  const v = get(env, name);
  if (v === undefined) return fallback;
  if (/^(true|yes|1)$/i.test(v)) return true;
  if (/^(false|no|0)$/i.test(v)) return false;
  throw new InputError(`Input "${name}" must be true or false, not "${v}".`);
}

function int(env: NodeJS.ProcessEnv, name: string): number | undefined {
  const v = get(env, name);
  if (v === undefined) return undefined;
  if (!/^\d+$/.test(v) || Number(v) <= 0) {
    throw new InputError(`Input "${name}" must be a whole number above 0, not "${v}".`);
  }
  return Number(v);
}

function oneOf<T extends string>(
  env: NodeJS.ProcessEnv,
  name: string,
  allowed: readonly T[],
  fallback: T,
): T {
  const v = get(env, name) ?? fallback;
  if (!(allowed as readonly string[]).includes(v)) {
    throw new InputError(`Input "${name}" must be one of ${allowed.join(', ')}, not "${v}".`);
  }
  return v as T;
}

export function readInputs(env: NodeJS.ProcessEnv): ActionInputs {
  const baseUrl = get(env, 'base-url');
  if (!baseUrl) throw new InputError('Input "base-url" is required (a preview URL you own).');
  if (!/^https?:\/\//.test(baseUrl)) {
    throw new InputError(`Input "base-url" must start with http:// or https://, not "${baseUrl}".`);
  }
  const providers = PROVIDER_KINDS.filter((k) => k !== 'fake' && k !== 'replay');
  const inputs: ActionInputs = {
    baseUrl,
    tasks: (get(env, 'tasks') ?? 'tasks/*.yaml').split(/\s+/).filter(Boolean),
    agent: oneOf(env, 'agent', AGENTS, 'llm'),
    provider: oneOf(env, 'provider', providers, 'github-models'),
    replay: bool(env, 'replay', false),
    failOn: oneOf(env, 'fail-on', FAIL_ON, 'never'),
    comment: bool(env, 'comment', true),
    commentId: get(env, 'comment-id') ?? 'default',
  };
  const optional = {
    model: get(env, 'model'),
    providerBaseUrl: get(env, 'provider-base-url'),
    apiKey: get(env, 'api-key'),
    githubToken: get(env, 'github-token'),
    maxSteps: int(env, 'max-steps'),
    maxRequests: int(env, 'max-requests'),
    repeats: int(env, 'repeats'),
    detailsUrl: get(env, 'details-url'),
  };
  for (const [k, v] of Object.entries(optional)) {
    if (v !== undefined) (inputs as unknown as Record<string, unknown>)[k] = v;
  }
  if (!/^[\w-]{1,40}$/.test(inputs.commentId)) {
    throw new InputError('Input "comment-id" may only use letters, numbers, "-" and "_".');
  }
  return inputs;
}
