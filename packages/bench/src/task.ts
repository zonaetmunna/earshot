/**
 * Load a case's task YAML. `${NAME}` values are expanded first (BASE_URL comes from the
 * harness), then the YAML is validated with `TaskSpecYamlSchema` from core.
 *
 * Note: builder A's `loadTaskFile` does the same for the CLI. This copy keeps the bench
 * independent of the runner, so the harness works with fake sessions in tests.
 */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parse } from 'yaml';
import { z } from 'zod';
import { TaskSpecYamlSchema, type BenchmarkCase, type TaskSpec } from '@earshot/core';

/** Replace `${NAME}` with `vars[NAME]`. Unknown names are an error. */
export function expandVars(
  text: string,
  vars: Readonly<Record<string, string | undefined>>,
): string {
  return text.replace(/\$\{([A-Z0-9_]+)\}/g, (_m, name: string) => {
    const value = vars[name];
    if (value === undefined) throw new Error(`bench: task uses \${${name}} but it is not set`);
    return value;
  });
}

export function parseTaskYaml(
  text: string,
  vars: Readonly<Record<string, string | undefined>>,
): TaskSpec {
  const raw: unknown = parse(expandVars(text, vars));
  const parsed = TaskSpecYamlSchema.safeParse(raw);
  if (!parsed.success) throw new Error(`bench: invalid task: ${z.prettifyError(parsed.error)}`);
  return parsed.data;
}

export interface TaskLoaderOptions {
  /** Folder that `taskFile` is relative to. */
  root: string;
  /** Site base URL without a trailing slash, for `${BASE_URL}`. */
  baseUrl: string;
  /** Extra variables (for example secrets from the environment). */
  vars?: Readonly<Record<string, string | undefined>>;
}

export function createTaskLoader(opts: TaskLoaderOptions): (c: BenchmarkCase) => Promise<TaskSpec> {
  const vars = { ...opts.vars, BASE_URL: opts.baseUrl.replace(/\/+$/, '') };
  return async (c) => {
    const path = resolve(opts.root, c.taskFile);
    let text: string;
    try {
      text = await readFile(path, 'utf8');
    } catch (err) {
      throw new Error(`bench: cannot read task ${path}: ${(err as Error).message}`, {
        cause: err,
      });
    }
    try {
      return parseTaskYaml(text, vars);
    } catch (err) {
      throw new Error(`${(err as Error).message} (in ${c.taskFile})`, { cause: err });
    }
  };
}
