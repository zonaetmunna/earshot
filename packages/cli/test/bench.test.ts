import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BenchSummaryFileSchema } from '@earshot/core/types';
import type { BenchmarkSummary, LlmProvider } from '@earshot/core/types';
import { benchCommand, type BenchModule } from '../src/commands/bench.ts';
import { parseBenchOptions } from '../src/options.ts';

const row: BenchmarkSummary = {
  tool: 'agent',
  model: 'baseline-rules',
  cases: 2,
  cleanCompletion: 1,
  recall: 0.5,
  precision: 1,
  falsePositiveRate: 0,
  stepsMean: 10,
  stepsP90: 12,
  usage: { requests: 0, inputTokens: 0, outputTokens: 0, cachedRequests: 0 },
};

let dir = '';
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
});

describe('earshot bench, run mode', () => {
  it('runs named agents plus an LLM agent and writes leaderboard.json', async () => {
    dir = await mkdtemp(join(tmpdir(), 'earshot-bench-'));
    const seen: { agents?: unknown[]; providerConfig?: unknown } = {};
    const fakeAgent = { provider: 'groq', model: 'm', run: () => Promise.reject(new Error('x')) };
    const bench = {
      summarise: () => [],
      createCoreAgent: (o: { provider?: LlmProvider }) => {
        expect(o.provider?.kind).toBe('groq');
        return fakeAgent;
      },
      runFixtureBenchmark: (o: { agents: readonly unknown[]; outDir: string }) => {
        seen.agents = [...o.agents];
        return Promise.resolve({
          json: join(o.outDir, 'results.json'),
          markdown: join(o.outDir, 'RESULTS.md'),
          rows: [],
          summaries: [row],
          note: 'baseline note',
          errors: 0,
        });
      },
    } as unknown as BenchModule;
    const opts = parseBenchOptions({
      agent: ['baseline', 'llm'],
      provider: 'groq',
      out: dir,
    });
    const logs: string[] = [];
    const file = await benchCommand(opts, {
      loadBenchModule: () => Promise.resolve(bench),
      loadProviders: () =>
        Promise.resolve({
          createProvider: (config) => {
            seen.providerConfig = config;
            return {
              kind: config.kind,
              model: config.model,
              chat: () => Promise.reject(new Error('not used')),
            };
          },
        }),
      env: { GROQ_API_KEY: 'not-a-real-key' },
      log: (l) => logs.push(l),
      now: () => new Date('2026-12-02T10:00:00.000Z'),
    });
    expect(seen.agents).toEqual(['baseline', fakeAgent]);
    expect(seen.providerConfig).toEqual({
      kind: 'groq',
      model: 'llama-3.3-70b-versatile',
      apiKeyEnv: 'GROQ_API_KEY',
    });
    expect(file.note).toBe('baseline note');
    const saved = BenchSummaryFileSchema.parse(
      JSON.parse(await readFile(join(dir, 'leaderboard.json'), 'utf8')),
    );
    expect(saved.rows).toHaveLength(1);
    expect(logs.join('\n')).toContain('baseline-rules');
  });

  it('refuses the fake provider for the llm agent', () => {
    expect(() => parseBenchOptions({ agent: ['llm'], provider: 'fake' })).toThrow('tests only');
  });
});
