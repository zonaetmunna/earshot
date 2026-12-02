import { describe, expect, it } from 'vitest';
import { buildProgram } from '../src/index.ts';
import type { BenchOptions, Handlers, ReportOptions, RunOptions } from '../src/index.ts';

function capture() {
  const calls: { run?: RunOptions; report?: ReportOptions; bench?: BenchOptions } = {};
  const handlers: Handlers = {
    run: (o) => ((calls.run = o), Promise.resolve(0)),
    report: (o) => ((calls.report = o), Promise.resolve(0)),
    bench: (o) => ((calls.bench = o), Promise.resolve(0)),
  };
  const program = buildProgram(handlers)
    .exitOverride()
    .configureOutput({ writeErr: () => {}, writeOut: () => {} });
  for (const cmd of program.commands) {
    cmd.exitOverride().configureOutput({ writeErr: () => {}, writeOut: () => {} });
  }
  const parse = (...args: string[]) => program.parseAsync(['node', 'earshot', ...args]);
  return { calls, parse };
}

describe('earshot CLI parsing', () => {
  it('parses run with provider, model, replay and budget flags', async () => {
    const { calls, parse } = capture();
    await parse(
      'run',
      'tasks/a.yaml',
      'tasks/b.yaml',
      '--base-url',
      'http://localhost:3000',
      '--provider',
      'gemini',
      '--model',
      'gemini-2.5-flash-lite',
      '--replay',
      '--max-steps',
      '25',
      '--max-tokens',
      '50000',
      '--fail-on',
      'blocker',
    );
    expect(calls.run).toMatchObject({
      tasks: ['tasks/a.yaml', 'tasks/b.yaml'],
      baseUrl: 'http://localhost:3000',
      provider: 'gemini',
      model: 'gemini-2.5-flash-lite',
      apiKeyEnv: 'GEMINI_API_KEY',
      replay: true,
      budget: { maxSteps: 25, maxTokens: 50000 },
      failOn: 'blocker',
    });
  });

  it('rejects an unknown provider before running anything', async () => {
    const { calls, parse } = capture();
    await expect(parse('run', 'a.yaml', '--provider', 'paid-ai')).rejects.toThrow();
    expect(calls.run).toBeUndefined();
  });

  it('needs at least one task file', async () => {
    const { parse } = capture();
    await expect(parse('run')).rejects.toThrow();
  });

  it('parses report and bench', async () => {
    const { calls, parse } = capture();
    await parse('report', 'run.json', '--format', 'summary');
    expect(calls.report).toEqual({ file: 'run.json', format: 'summary' });
    await parse('bench', '--cases', 'cases.json', '--results', 'results.jsonl', '--out', 'lb.json');
    expect(calls.bench).toEqual({
      mode: 'score',
      cases: 'cases.json',
      results: 'results.jsonl',
      out: 'lb.json',
      json: false,
    });
  });

  it('parses bench run mode with repeated flags', async () => {
    const { calls, parse } = capture();
    await parse('bench', '--agent', 'baseline', '--axe', '--filter', 'login', '--filter', 'search');
    expect(calls.bench).toEqual({
      mode: 'run',
      agents: ['baseline'],
      axe: true,
      filter: ['login', 'search'],
      out: '.earshot/bench',
      json: false,
    });
    await expect(parse('bench', '--agent', 'gpt')).rejects.toThrow();
  });
});
