import { describe, expect, it } from 'vitest';
import { EMPTY_USAGE, type BenchmarkCase, type BenchmarkResult } from '@earshot/core';
import { scoreFindings } from '../src/harness.ts';
import { isBlockingFinding, summarise, summariseDetailed } from '../src/metrics.ts';
import { agentRun, barrier, bcase, f } from './helpers.ts';

// A small world where every number below can be checked by hand.
const c1 = bcase('c1');
const c2 = bcase('c2');
const b1 = bcase('b1', [barrier('div_as_button')]);
const b2 = bcase('b2', [
  barrier('missing_headings', 'degrading'),
  barrier('unannounced_status', 'degrading'),
]);
const cases: BenchmarkCase[] = [c1, c2, b1, b2];

const agentResults: BenchmarkResult[] = [
  agentRun(c1, 0, 'completed', 10),
  agentRun(c1, 1, 'completed', 12),
  agentRun(c1, 2, 'stuck', 30, [f('unknown', 5, 'loop')]), // blocking false alarm
  agentRun(c2, 0, 'stuck', 20),
  agentRun(c2, 1, 'stuck', 22, [f('missing_headings', 2)]), // degrading false alarm
  agentRun(c2, 2, 'completed', 8),
  agentRun(b1, 0, 'stuck', 15, [f('div_as_button', 4)]), // tp
  agentRun(b1, 1, 'stuck', 40), // fn
  agentRun(b1, 2, 'completed', 9, [f('focus_trap', 3)]), // fp + fn
  agentRun(b2, 0, 'completed', 11, [f('missing_headings', 2)]), // tp + fn
  agentRun(b2, 1, 'completed', 13, [
    f('missing_headings', 2),
    f('unannounced_status', 6),
    f('unknown', 7, 'loop'),
  ]), // 2 tp + fp
];

function axeRun(c: BenchmarkCase, findings: ReturnType<typeof f>[]): BenchmarkResult {
  return {
    caseId: c.id,
    tool: 'axe',
    model: 'axe-core test',
    repeatIndex: 0,
    findings,
    match: scoreFindings(c, findings, { ignoreLocation: true }),
    steps: 0,
    usage: EMPTY_USAGE,
  };
}
const axeResults = [
  axeRun(c1, []),
  axeRun(c2, [f('missing_headings', 0)]),
  axeRun(b1, []),
  axeRun(b2, [f('missing_headings', 0)]),
];

describe('summariseDetailed: agent row', () => {
  const [row] = summariseDetailed(cases, agentResults);

  it('counts cases, runs and the matching totals', () => {
    expect(row).toMatchObject({ tool: 'agent', model: 'test-model', provider: 'fake' });
    expect(row).toMatchObject({ cases: 4, runs: 11, cleanCases: 2, barrierCases: 2 });
    expect(row).toMatchObject({ tp: 4, fp: 2, fn: 3, cleanFalsePositives: 2, errors: 0 });
  });

  it('computes clean completion by majority of repeats', () => {
    // c1: 2 of 3 completed (yes), c2: 1 of 3 (no).
    expect(row!.cleanCompletion).toBe(0.5);
  });

  it('computes recall, precision and FP rate', () => {
    expect(row!.recall).toBeCloseTo(4 / 7);
    expect(row!.precision).toBeCloseTo(4 / 6);
    // Only c1 #2 has a BLOCKING finding; the missing_headings one on c2 is degrading.
    expect(row!.falsePositiveRate).toBeCloseTo(1 / 6);
  });

  it('computes outcome accuracy, blocked detection and stability', () => {
    expect(row!.outcomeAccuracy).toBeCloseTo(7 / 11);
    expect(row!.blockedDetection).toBeCloseTo(2 / 3);
    expect(row!.stability).toBeCloseTo(1 / 4);
  });

  it('computes steps (mean, p90) and requests per task', () => {
    expect(row!.stepsMean).toBeCloseTo(190 / 11);
    expect(row!.stepsP90).toBe(30);
    expect(row!.requestsPerTask).toBeCloseTo(190 / 11);
    expect(row!.usage.requests).toBe(190);
  });

  it('computes per-barrier recall', () => {
    expect(row!.perBarrier).toEqual({
      div_as_button: { seeded: 3, found: 1 },
      missing_headings: { seeded: 2, found: 2 },
      unannounced_status: { seeded: 2, found: 1 },
    });
  });
});

describe('summariseDetailed: axe row', () => {
  const rows = summariseDetailed(cases, [...agentResults, ...axeResults]);

  it('gives one row per tool and model, in first-seen order', () => {
    expect(rows.map((r) => r.label)).toEqual(['test-model (fake)', 'axe-core test']);
  });

  it('has no completion or step numbers for axe', () => {
    const axe = rows[1]!;
    expect(axe).toMatchObject({
      cleanCompletion: null,
      stepsMean: null,
      stepsP90: null,
      outcomeAccuracy: null,
      requestsPerTask: null,
    });
    expect(axe).toMatchObject({ tp: 1, fp: 0, fn: 2, cleanFalsePositives: 1 });
    expect(axe.recall).toBeCloseTo(1 / 3);
    expect(axe.precision).toBe(1);
    expect(axe.falsePositiveRate).toBe(0);
  });
});

describe('summarise (contract rows)', () => {
  it('returns BenchmarkSummary objects only', () => {
    const [s] = summarise(cases, agentResults);
    expect(Object.keys(s!).sort()).toEqual(
      [
        'tool',
        'model',
        'cases',
        'cleanCompletion',
        'recall',
        'precision',
        'falsePositiveRate',
        'stepsMean',
        'stepsP90',
        'usage',
      ].sort(),
    );
  });

  it('gives 0 (not NaN) when there is nothing to count', () => {
    const [s] = summarise([c1], [agentRun(c1, 0, 'completed', 5)]);
    expect(s).toMatchObject({ recall: 0, precision: 0, falsePositiveRate: 0, cleanCompletion: 1 });
  });

  it('rejects results for unknown cases', () => {
    expect(() => summarise([c1], [agentRun(b1, 0, 'stuck', 3)])).toThrow(/unknown case "b1"/);
  });

  it('returns no rows for no results', () => {
    expect(summarise(cases, [])).toEqual([]);
  });
});

describe('isBlockingFinding', () => {
  it('knows blocking and degrading types', () => {
    expect(isBlockingFinding({ barrierType: 'focus_trap' })).toBe(true);
    expect(isBlockingFinding({ barrierType: 'unknown' })).toBe(true);
    expect(isBlockingFinding({ barrierType: 'missing_headings' })).toBe(false);
  });
});
