import { describe, expect, it } from 'vitest';
import { fallbackMarkdown, shouldFail } from '../src/report-utils.ts';
import { formatLeaderboard } from '../src/commands/bench.ts';
import { finding, journey, report } from './fixtures.ts';

describe('shouldFail', () => {
  const clean = report([journey()]);
  const stuck = report([journey({ verdict: 'stuck', findings: [finding] })]);
  const flaky = report([journey({ verdict: 'flaky' })]);

  it('follows --fail-on', () => {
    expect(shouldFail(stuck, 'never')).toBe(false);
    expect(shouldFail(stuck, 'blocker')).toBe(true);
    expect(shouldFail(flaky, 'blocker')).toBe(false);
    expect(shouldFail(flaky, 'any')).toBe(true);
    expect(shouldFail(clean, 'any')).toBe(false);
  });
});

describe('fallbackMarkdown', () => {
  it('shows one row per journey and escapes pipes', () => {
    const md = fallbackMarkdown(
      report([
        journey({
          verdict: 'stuck',
          repeats: { total: 3, completed: 0, stuckSamePlace: 3 },
          findings: [finding],
        }),
      ]),
    );
    expect(md).toContain(
      '| contact-form | Stuck | step 7 | Unannounced error | 3.3.1 4.1.3 | 0/3 |',
    );
    expect(md).toContain('Triage, not certification');
  });
});

describe('formatLeaderboard', () => {
  it('sorts by recall and prints n/a for missing values', () => {
    const usage = { requests: 5, inputTokens: 0, outputTokens: 0, cachedRequests: 0 };
    const table = formatLeaderboard([
      {
        tool: 'axe',
        cases: 10,
        cleanCompletion: null,
        recall: 0.3,
        precision: 0.9,
        falsePositiveRate: 0.1,
        stepsMean: null,
        stepsP90: null,
        usage,
      },
      {
        tool: 'agent',
        model: 'qwen3:4b-instruct',
        cases: 10,
        cleanCompletion: 0.8,
        recall: 0.6,
        precision: 0.7,
        falsePositiveRate: 0.2,
        stepsMean: 21.25,
        stepsP90: 40,
        usage,
      },
    ]);
    const rows = table.split('\n');
    expect(rows[2]).toContain('qwen3:4b-instruct');
    expect(rows[3]).toContain('axe-core (rules) | 10 | n/a | 30%');
  });
});

describe('summaryLines', () => {
  it('shows why a journey errored', async () => {
    const { summaryLines } = await import('../src/report-utils.ts');
    const { result } = await import('./fixtures.ts');
    const lines = summaryLines(
      report([
        journey({
          verdict: 'error',
          runs: [result({ status: 'error', error: 'cache_miss: no answer' })],
        }),
      ]),
    );
    expect(lines[0]).toContain('cache_miss: no answer');
  });
});
