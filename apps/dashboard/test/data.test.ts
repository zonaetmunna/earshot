import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadLeaderboards, loadReports } from '../lib/data.ts';
import { parseBenchSummaryFile } from '../lib/bench.ts';

const DATA = join(import.meta.dirname, '..', 'data');

describe('data in apps/dashboard/data', () => {
  it('has valid reports: samples are marked SAMPLE, real ones come from the baseline agent', async () => {
    const { reports, problems } = await loadReports(DATA);
    expect(problems).toEqual([]);
    const samples = reports.filter((r) => r.sample);
    const real = reports.filter((r) => !r.sample);
    expect(samples).toHaveLength(2);
    for (const r of samples) {
      expect(r.report.tool.version).toContain('sample');
      for (const j of r.report.journeys) expect(j.goal).toMatch(/^\[SAMPLE\]/);
    }
    for (const r of real) {
      expect(r.report.tool.version).not.toContain('sample');
      expect(r.report.model).toBe('baseline-rules');
      expect(r.report.usage.requests).toBe(0);
    }
  });

  it('has a valid sample leaderboard and a real baseline leaderboard with a note', async () => {
    const boards = await loadLeaderboards(join(DATA, 'bench'));
    expect(boards.filter((b) => b.sample)).toHaveLength(1);
    const real = boards.filter((b) => !b.sample);
    for (const b of [...boards]) expect(b.data.rows.length).toBeGreaterThan(0);
    for (const b of real) expect(b.data.note).toMatch(/no LLM/);
  });
});

describe('loadReports', () => {
  let dir = '';
  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it('skips broken files and lists them as problems', async () => {
    dir = await mkdtemp(join(tmpdir(), 'earshot-dash-'));
    await writeFile(join(dir, 'broken.json'), '{ not json');
    await writeFile(join(dir, 'wrong.json'), JSON.stringify({ schema: 'other' }));
    const { reports, problems } = await loadReports(dir);
    expect(reports).toEqual([]);
    expect(problems.map((p) => p.file)).toEqual(['broken.json', 'wrong.json']);
  });

  it('returns nothing for a missing folder', async () => {
    expect((await loadReports('/no/such/folder')).reports).toEqual([]);
  });
});

describe('parseBenchSummaryFile', () => {
  it('rejects rates outside 0..1', () => {
    expect(() =>
      parseBenchSummaryFile({
        schema: 'earshot.bench-summary/v1',
        generatedAt: '2026-12-02T00:00:00.000Z',
        rows: [{ tool: 'agent', cases: 1, cleanCompletion: null, recall: 1.5 }],
      }),
    ).toThrow(/rows\.0\.recall/);
  });
});
