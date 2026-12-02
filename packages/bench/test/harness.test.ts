import { describe, expect, it } from 'vitest';
import type { AxeViolationSummary, BenchmarkCase, TaskSpec } from '@earshot/core';
import { createOracleAgent, makeJourneyResult } from '../src/fake.ts';
import {
  combineWithAxe,
  runBenchmark,
  type AgentUnderTest,
  type AxeScanner,
} from '../src/harness.ts';
import { loadManifest, toBenchmarkCase } from '../src/manifest.ts';
import { summariseDetailed } from '../src/metrics.ts';
import { createTaskLoader } from '../src/task.ts';
import { agentRun, barrier, bcase, f } from './helpers.ts';

function fakeTask(c: BenchmarkCase): Promise<TaskSpec> {
  return Promise.resolve({
    id: c.id,
    goal: 'test',
    startUrl: `http://fixtures.test/${c.id}`,
    testData: {},
    success: { mode: 'all', conditions: [{ kind: 'text_visible', text: 'done' }] },
    maxSteps: 10,
    budget: { maxSteps: 10, maxMinutes: 1 },
    safety: { allowedOrigins: [], forbidActivateNames: [] },
    repeats: 2,
  });
}

const fakeAxe = (byUrl: Record<string, AxeViolationSummary[]>): AxeScanner => ({
  name: 'axe-core fake',
  scan: (url) => Promise.resolve(byUrl[url] ?? []),
});

const violation = (id: string): AxeViolationSummary => ({
  id,
  impact: 'serious',
  help: `help for ${id}`,
  targets: ['#x'],
});

describe('runBenchmark', () => {
  const clean = bcase('flow--clean');
  const blocked = bcase('flow--icon', [barrier('icon_button_no_name')]);

  it('runs every agent for every repeat and scores each run', async () => {
    const out = await runBenchmark({
      cases: [clean, blocked],
      loadTask: fakeTask,
      agents: [createOracleAgent()],
    });
    expect(out.errors).toEqual([]);
    expect(out.results).toHaveLength(4); // 2 cases x 2 repeats (from the task)
    const blockedRuns = out.results.filter((r) => r.caseId === blocked.id);
    expect(blockedRuns.map((r) => r.match)).toEqual([
      { tp: 1, fp: 0, fn: 0 },
      { tp: 1, fp: 0, fn: 0 },
    ]);
    expect(blockedRuns.map((r) => r.status)).toEqual(['stuck', 'stuck']);
  });

  it('lets the caller override repeats', async () => {
    const out = await runBenchmark({
      cases: [clean],
      loadTask: fakeTask,
      agents: [createOracleAgent()],
      repeats: 3,
    });
    expect(out.results.map((r) => r.repeatIndex)).toEqual([0, 1, 2]);
  });

  it('runs axe once per case, keeps unmapped rules apart, and adds agent + axe rows', async () => {
    const out = await runBenchmark({
      cases: [clean, blocked],
      loadTask: fakeTask,
      agents: [createOracleAgent({ missEvery: 1 })], // misses every barrier
      repeats: 1,
      axe: {
        scanner: fakeAxe({
          'http://fixtures.test/flow--icon': [
            violation('button-name'),
            violation('color-contrast'),
          ],
        }),
      },
    });
    const axe = out.results.filter((r) => r.tool === 'axe');
    expect(axe).toHaveLength(2);
    expect(axe[1]!.match).toEqual({ tp: 1, fp: 0, fn: 0 });
    expect(out.axeUnmapped).toEqual({ 'flow--icon': [violation('color-contrast')] });

    const rows = summariseDetailed([clean, blocked], out.results);
    expect(rows.map((r) => r.label)).toEqual([
      'axe-core fake',
      'oracle (fake)',
      'oracle + axe (fake)',
    ]);
    expect(rows.map((r) => r.recall)).toEqual([1, 0, 1]);
  });

  it('records a thrown agent error as an error run and keeps going', async () => {
    const broken: AgentUnderTest = {
      provider: 'fake',
      model: 'broken',
      run: () => Promise.reject(new Error('boom')),
    };
    const out = await runBenchmark({
      cases: [clean, blocked],
      loadTask: fakeTask,
      agents: [broken],
      repeats: 1,
    });
    expect(out.results.map((r) => r.status)).toEqual(['error', 'error']);
    expect(out.results[1]!.match).toEqual({ tp: 0, fp: 0, fn: 1 });
    expect(out.errors.map((e) => e.message)).toEqual(['boom', 'boom']);
    expect(summariseDetailed([clean, blocked], out.results)[0]!.errors).toBe(2);
  });

  it('records an error status from the agent', async () => {
    const failing: AgentUnderTest = {
      provider: 'fake',
      model: 'x',
      run: ({ benchCase }) =>
        Promise.resolve({
          ...makeJourneyResult({ taskId: benchCase.id, status: 'error' }),
          error: 'rate limited',
        }),
    };
    const out = await runBenchmark({
      cases: [clean],
      loadTask: fakeTask,
      agents: [failing],
      repeats: 1,
    });
    expect(out.errors).toEqual([
      { caseId: clean.id, tool: 'agent', model: 'x', repeatIndex: 0, message: 'rate limited' },
    ]);
  });

  it('skips a case whose task cannot load, and records axe errors', async () => {
    const out = await runBenchmark({
      cases: [clean, blocked],
      loadTask: (c) => (c.id === clean.id ? Promise.reject(new Error('bad yaml')) : fakeTask(c)),
      agents: [],
      axe: { scanner: { name: 'axe', scan: () => Promise.reject(new Error('no browser')) } },
    });
    expect(out.results).toEqual([]);
    expect(out.errors.map((e) => `${e.tool}:${e.message}`)).toEqual([
      'task:bad yaml',
      'axe:no browser',
    ]);
  });

  it('reports progress', async () => {
    const events: string[] = [];
    await runBenchmark({
      cases: [clean],
      loadTask: fakeTask,
      agents: [createOracleAgent()],
      repeats: 1,
      onProgress: (e) => events.push(e.kind),
    });
    expect(events).toEqual(['agent']);
  });
});

describe('combineWithAxe', () => {
  it('counts a barrier as found if either tool found it', () => {
    const c = bcase('x', [barrier('focus_trap'), barrier('icon_button_no_name')]);
    const agent = agentRun(c, 0, 'stuck', 5, [f('focus_trap', 3)]);
    const axe = {
      ...agentRun(c, 0, 'stuck', 0, [f('icon_button_no_name', 0), f('missing_headings', 0)]),
      tool: 'axe' as const,
    };
    const both = combineWithAxe(c, agent, axe);
    expect(both.match).toEqual({ tp: 2, fp: 1, fn: 0 });
    expect(both.model).toBe('test-model + axe');
    expect(both.findings).toHaveLength(3);
  });
});

describe('the whole pipeline on the real manifest with the oracle agent', () => {
  it('scores near-perfect for an oracle that makes no mistakes', async () => {
    const { manifest, root } = await loadManifest();
    const cases = manifest.cases.map(toBenchmarkCase);
    const out = await runBenchmark({
      cases,
      loadTask: createTaskLoader({ root, baseUrl: 'http://127.0.0.1:1' }),
      agents: [createOracleAgent()],
      repeats: 1,
    });
    expect(out.errors).toEqual([]);
    const [row] = summariseDetailed(cases, out.results);
    expect(row).toMatchObject({
      cases: cases.length,
      cleanCompletion: 1,
      recall: 1,
      precision: 1,
      falsePositiveRate: 0,
      outcomeAccuracy: 1,
      blockedDetection: 1,
    });
  });
});
