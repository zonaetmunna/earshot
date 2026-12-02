import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ReportSchema } from '@earshot/core/types';
import type { JourneySession, TaskSpec } from '@earshot/core/types';
import {
  applyOverrides,
  runCommand,
  runFolderName,
  toProviderConfig,
} from '../src/commands/run.ts';
import type { CoreModules } from '../src/core-loader.ts';
import { parseRunOptions } from '../src/options.ts';
import { result } from './fixtures.ts';

const task: TaskSpec = {
  id: 'contact-form',
  goal: 'Send the contact form',
  startUrl: 'http://localhost:3000/contact',
  testData: {},
  success: { mode: 'all', conditions: [{ kind: 'text_visible', text: 'Thanks' }] },
  maxSteps: 60,
  budget: { maxSteps: 60, maxMinutes: 5 },
  safety: { allowedOrigins: [], forbidActivateNames: [] },
  repeats: 2,
};

/** Fake core: no browser, no LLM. The 2nd run "crashes" to test error handling. */
function fakeCore(closed: string[]): CoreModules {
  let n = 0;
  const session = {
    close: () => (closed.push('closed'), Promise.resolve()),
  } as unknown as JourneySession;
  return {
    runner: {
      loadTaskFile: () => Promise.resolve(task),
      createJourneySession: () => Promise.resolve(session),
    },
    providers: {
      createProvider: (c, o) => {
        closed.push(`provider cache ${o?.cacheDir ?? '-'}`);
        return { kind: c.kind, model: c.model, chat: () => Promise.reject(new Error('no')) };
      },
    },
    agent: {
      runJourney: ({ repeatIndex }) => {
        n++;
        return n === 2
          ? Promise.reject(new Error('browser died'))
          : Promise.resolve(result({ repeatIndex: repeatIndex ?? 0 }));
      },
    },
    report: {
      renderMarkdown: () => {
        throw new Error('report: renderMarkdown is not implemented yet');
      },
      buildJourneyReport: () => {
        throw new Error('report: buildJourneyReport is not implemented yet');
      },
    },
  };
}

let dir = '';
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
});

describe('runCommand', () => {
  it('runs every repeat, records crashes as errors and writes valid run.json', async () => {
    dir = await mkdtemp(join(tmpdir(), 'earshot-cli-'));
    const closed: string[] = [];
    const env: NodeJS.ProcessEnv = {};
    const opts = parseRunOptions(['a.yaml'], {
      out: dir,
      baseUrl: 'http://localhost:3000',
      failOn: 'blocker',
    });
    const out = await runCommand(opts, {
      loadCore: () => Promise.resolve(fakeCore(closed)),
      log: () => {},
      now: () => new Date('2026-12-02T10:00:00.000Z'),
      env,
      version: '0.0.0',
    });
    expect(env.BASE_URL).toBe('http://localhost:3000');
    expect(closed).toEqual(['provider cache .earshot/cache/llm', 'closed', 'closed']);
    const saved = ReportSchema.parse(JSON.parse(await readFile(out.runJsonPath, 'utf8')));
    expect(saved.journeys[0]?.verdict).toBe('flaky');
    expect(saved.journeys[0]?.runs[1]?.error).toBe('browser died');
    expect(saved.usage.requests).toBe(3);
    expect(out.failed).toBe(false);
    expect(await readFile(out.reportMdPath, 'utf8')).toContain('Earshot journey check');
  });
});

describe('runCommand with the baseline agent', () => {
  it('uses a fresh BaselineAgent and the diagnoser, and never creates a provider', async () => {
    dir = await mkdtemp(join(tmpdir(), 'earshot-cli-'));
    const seen: string[] = [];
    const core = fakeCore(seen);
    const session = { close: () => Promise.resolve() } as unknown as JourneySession;
    const diagnoser = { diagnose: () => Promise.resolve([]) };
    const policies = new Set<unknown>();
    class FakeBaseline {
      readonly provider = 'fake' as const;
      readonly model = 'baseline-rules';
      decide(): never {
        throw new Error('not used');
      }
    }
    core.agent = {
      BaselineAgent: FakeBaseline,
      runJourney: (o) => {
        policies.add(o.policy);
        expect(o.provider).toBeUndefined();
        expect(o.diagnoser).toBe(diagnoser);
        return Promise.resolve(
          result({
            repeatIndex: o.repeatIndex ?? 0,
            provider: 'fake',
            model: 'baseline-rules',
            usage: { requests: 0, inputTokens: 0, outputTokens: 0, cachedRequests: 0 },
          }),
        );
      },
    };
    core.runner.createDiagnosedSession = () => Promise.resolve({ session, diagnoser });
    const opts = parseRunOptions(['a.yaml'], { out: dir, agent: 'baseline' });
    const out = await runCommand(opts, {
      loadCore: () => Promise.resolve(core),
      log: () => {},
      now: () => new Date('2026-12-02T10:00:00.000Z'),
      env: {},
      version: '0.0.0',
    });
    expect(seen.filter((l) => l.startsWith('provider'))).toEqual([]);
    expect(policies.size).toBe(2);
    expect(out.report.model).toBe('baseline-rules');
    expect(out.report.usage.requests).toBe(0);
  });
});

describe('run helpers', () => {
  it('builds a provider config with a key env NAME only', () => {
    const opts = parseRunOptions(['a.yaml'], { provider: 'openai-compatible' });
    expect(toProviderConfig(opts, { OPENAI_COMPAT_BASE_URL: 'http://x.test/v1' })).toEqual({
      kind: 'openai-compatible',
      model: 'default',
      baseUrl: 'http://x.test/v1',
      apiKeyEnv: 'OPENAI_COMPAT_API_KEY',
    });
    const replay = parseRunOptions(['a.yaml'], { provider: 'groq', replay: true });
    expect(toProviderConfig(replay, {})).toEqual({
      kind: 'replay',
      model: 'llama-3.3-70b-versatile',
    });
  });

  it('applies budget overrides on top of the task', () => {
    const t = applyOverrides(task, parseRunOptions(['a.yaml'], { maxSteps: '10', repeats: '1' }));
    expect(t.budget).toEqual({ maxSteps: 10, maxMinutes: 5 });
    expect(t.maxSteps).toBe(10);
    expect(t.repeats).toBe(1);
  });

  it('makes a folder name without colons', () => {
    expect(runFolderName(new Date('2026-12-02T10:30:00.123Z'))).toBe('2026-12-02T10-30-00-123Z');
  });
});
