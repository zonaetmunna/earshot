import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  cell,
  num,
  pct,
  renderLeaderboard,
  writeBenchmarkOutput,
  type BenchmarkMeta,
} from '../src/leaderboard.ts';
import { summariseDetailed } from '../src/metrics.ts';
import { agentRun, barrier, bcase, f } from './helpers.ts';

const meta: BenchmarkMeta = {
  generatedAt: '2026-12-02T10:00:00.000Z',
  flows: 2,
  cases: 2,
  repeats: 1,
  commit: 'abc123',
};
const c = bcase('a--clean');
const b = bcase('a--trap', [barrier('focus_trap')]);
const results = [
  agentRun(c, 0, 'completed', 10),
  agentRun(b, 0, 'stuck', 20, [f('focus_trap', 5)]),
];

describe('formatting', () => {
  it('formats percentages, numbers and table cells', () => {
    expect(pct(null)).toBe('n/a');
    expect(pct(0.666)).toBe('67%');
    expect(num(null)).toBe('n/a');
    expect(num(2.345)).toBe('2.3');
    expect(cell('a|b\nc')).toBe('a\\|b c');
  });
});

describe('renderLeaderboard', () => {
  const md = renderLeaderboard(summariseDetailed([c, b], results), meta);

  it('has a header line with the run facts', () => {
    expect(md.split('\n')[0]).toBe(
      'Earshot benchmark · 2 flows · 2 cases · repeats: 1 · 2026-12-02 · commit abc123',
    );
  });

  it('has the main table with one row per model', () => {
    expect(md).toContain(
      '| Tool / model | Cases | Clean done | Recall | Precision | FP rate | Outcome acc. | Req/task | Steps (mean/p90) |',
    );
    expect(md).toContain(
      '| test-model (fake) | 2 | 100% | 100% | 100% | 0% | 100% | 15.0 | 15.0/20 |',
    );
  });

  it('has the per-barrier table', () => {
    expect(md).toContain('| Barrier type | test-model (fake) |');
    expect(md).toContain('| focus_trap | 100% (1/1) |');
  });

  it('says it is triage, not certification', () => {
    expect(md).toContain('triage, not certification');
  });
});

describe('writeBenchmarkOutput', () => {
  it('writes results.json and RESULTS.md', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'earshot-bench-'));
    try {
      const rows = summariseDetailed([c, b], results);
      const paths = await writeBenchmarkOutput(dir, { meta, cases: [c, b], results, rows });
      const json = JSON.parse(await readFile(paths.json, 'utf8')) as Record<string, unknown>;
      expect(json['schema']).toBe('earshot.bench-results/v1');
      expect(json['summaries']).toHaveLength(1);
      expect(json['results']).toHaveLength(2);
      expect(await readFile(paths.markdown, 'utf8')).toContain('| focus_trap |');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
