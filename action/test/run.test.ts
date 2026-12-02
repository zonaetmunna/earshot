import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { run } from '../src/index.ts';

const FAKE_CLI = join(import.meta.dirname, 'fixtures', 'fake-cli.mjs');
let ws = '';

beforeEach(async () => {
  ws = await mkdtemp(join(tmpdir(), 'earshot-action-'));
  await mkdir(join(ws, 'tasks'));
  await writeFile(join(ws, 'tasks', 'a.yaml'), 'id: a\n');
});
afterEach(async () => {
  await rm(ws, { recursive: true, force: true });
});

function env(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    INPUT_BASE_URL: 'https://preview.example.com',
    INPUT_API_KEY: 'sk-test',
    INPUT_PROVIDER: 'groq',
    GITHUB_WORKSPACE: ws,
    GITHUB_OUTPUT: join(ws, 'out.txt'),
    GITHUB_STEP_SUMMARY: join(ws, 'summary.md'),
    EARSHOT_CLI: FAKE_CLI,
    ...extra,
  };
}

describe('run (with a fake CLI, no network)', () => {
  it('runs the CLI, writes the summary and outputs, and honours fail-on', async () => {
    expect(await run(env())).toBe(0);
    const summary = await readFile(join(ws, 'summary.md'), 'utf8');
    expect(summary).toContain('| a | Stuck |');
    const outputs = await readFile(join(ws, 'out.txt'), 'utf8');
    expect(outputs).toContain('journeys=1');
    expect(outputs).toContain('failed=false');
    const called = JSON.parse(
      await readFile(join(ws, '.earshot/runs/test-run/args.json'), 'utf8'),
    ) as {
      args: string[];
      key: string;
    };
    expect(called.args).toContain(join(ws, 'tasks', 'a.yaml'));
    expect(called.args).not.toContain('sk-test');
    expect(called.key).toBe('sk-test');

    expect(await run(env({ INPUT_FAIL_ON: 'blocker' }))).toBe(1);
  });

  it('fails clearly when no task file matches', async () => {
    expect(await run(env({ INPUT_TASKS: 'nothing/*.yaml' }))).toBe(1);
  });
});
