/**
 * Task YAML loader: read the file, expand `${ENV}` values, validate with the contract
 * schema (`TaskSpecYamlSchema`) and return a camelCase `TaskSpec`.
 */
import { readFile } from 'node:fs/promises';
import { parse as parseYaml } from 'yaml';
import type { z } from 'zod';
import { TaskSpecYamlSchema } from '../types.ts';
import type { TaskSpec } from '../types.ts';

/** A task file that cannot be used. The message lists every problem. */
export class TaskSpecError extends Error {
  readonly source: string;
  readonly problems: string[];
  constructor(source: string, problems: string[]) {
    super(`Invalid task ${source}:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    this.name = 'TaskSpecError';
    this.source = source;
    this.problems = problems;
  }
}

export type Env = Readonly<Record<string, string | undefined>>;

const ENV_RE = /\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g;

/**
 * Expand `${NAME}` and `${NAME:-default}` in every string of a parsed YAML value.
 * Missing variables without a default are collected into `missing`.
 */
export function expandEnv(value: unknown, env: Env, missing: Set<string>): unknown {
  if (typeof value === 'string') {
    return value.replace(ENV_RE, (_whole, name: string, fallback: string | undefined) => {
      const v = env[name];
      if (v !== undefined && v !== '') return v;
      if (fallback !== undefined) return fallback;
      missing.add(name);
      return '';
    });
  }
  if (Array.isArray(value)) return value.map((v) => expandEnv(v, env, missing));
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = expandEnv(v, env, missing);
    return out;
  }
  return value;
}

function formatZodIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const where = issue.path.length > 0 ? issue.path.join('.') : '(root)';
    return `${where}: ${issue.message}`;
  });
}

/** Parse task YAML text. `source` is only used in error messages. */
export function parseTaskYaml(text: string, env: Env = process.env, source = 'task'): TaskSpec {
  let raw: unknown;
  try {
    raw = parseYaml(text);
  } catch (err) {
    throw new TaskSpecError(source, [`YAML syntax: ${(err as Error).message}`]);
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new TaskSpecError(source, ['the file must be a YAML mapping (key: value)']);
  }
  const missing = new Set<string>();
  const expanded = expandEnv(raw, env, missing);
  if (missing.size > 0) {
    throw new TaskSpecError(
      source,
      [...missing].map((n) => `environment variable ${n} is not set (use \${${n}:-default})`),
    );
  }
  const result = TaskSpecYamlSchema.safeParse(expanded);
  if (!result.success) throw new TaskSpecError(source, formatZodIssues(result.error));
  const task = result.data;
  try {
    new URL(task.startUrl);
  } catch {
    throw new TaskSpecError(source, [`start_url: not an absolute URL: ${task.startUrl}`]);
  }
  return task;
}

/** Read and validate one task file. */
export async function loadTaskFile(path: string, env: Env = process.env): Promise<TaskSpec> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (err) {
    throw new TaskSpecError(path, [`cannot read file: ${(err as Error).message}`]);
  }
  return parseTaskYaml(text, env, path);
}
