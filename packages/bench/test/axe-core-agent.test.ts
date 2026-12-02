import { describe, expect, it, vi } from 'vitest';
import type { JourneySession, LlmProvider, TaskSpec } from '@earshot/core';
import { AXE_RULE_BARRIER, axeToFindings } from '../src/axe.ts';
import { axeRunScript } from '../src/axe-playwright.ts';
import { createBaselineAgent, createCoreAgent } from '../src/core-agent.ts';
import { makeJourneyResult } from '../src/fake.ts';

describe('axeToFindings', () => {
  it('maps known rules to barrier findings and keeps the rest apart', () => {
    const { findings, unmapped } = axeToFindings([
      { id: 'label', impact: 'critical', help: 'Form elements must have labels', targets: ['#a'] },
      { id: 'heading-order', impact: 'moderate', help: 'Heading levels', targets: ['h3'] },
      { id: 'color-contrast', impact: 'serious', help: 'Contrast', targets: ['p'] },
    ]);
    expect(findings.map((f) => [f.barrierType, f.confidence, f.wcag])).toEqual([
      ['unlabeled_input', 'high', ['1.3.1', '3.3.2', '4.1.2']],
      ['missing_headings', 'medium', ['1.3.1', '2.4.6']],
    ]);
    expect(findings[0]!.evidence.diagnoser?.axe[0]?.id).toBe('label');
    expect(unmapped.map((v) => v.id)).toEqual(['color-contrast']);
  });

  it('maps only to real barrier types', () => {
    expect(Object.values(AXE_RULE_BARRIER)).not.toContain('unknown');
  });

  it('builds a page script that enables the extra rules', () => {
    expect(axeRunScript(['x-rule'])).toContain('{"x-rule":{"enabled":true}}');
  });
});

describe('createCoreAgent', () => {
  const task = { id: 't', repeats: 1 } as TaskSpec;
  const provider: LlmProvider = {
    kind: 'ollama',
    model: 'qwen3:4b-instruct',
    chat: () => Promise.reject(new Error('not used')),
  };

  it('opens a session, runs the journey and always closes the session', async () => {
    const close = vi.fn(() => Promise.resolve());
    const session = { close } as unknown as JourneySession;
    const sessionFactory = vi.fn(() => Promise.resolve(session));
    const runJourney = vi.fn(() =>
      Promise.resolve(makeJourneyResult({ taskId: 't', status: 'completed' })),
    );
    const agent = createCoreAgent({ provider, sessionFactory, runJourney });
    expect(agent).toMatchObject({ provider: 'ollama', model: 'qwen3:4b-instruct' });

    const jr = await agent.run({ benchCase: {} as never, task, repeatIndex: 2 });
    expect(jr.status).toBe('completed');
    expect(sessionFactory).toHaveBeenCalledWith({ task, headless: true });
    expect(runJourney).toHaveBeenCalledWith({ task, session, provider, repeatIndex: 2 });
    expect(close).toHaveBeenCalledTimes(1);

    runJourney.mockRejectedValueOnce(new Error('agent failed'));
    await expect(agent.run({ benchCase: {} as never, task, repeatIndex: 0 })).rejects.toThrow(
      'agent failed',
    );
    expect(close).toHaveBeenCalledTimes(2);
  });
});

describe('createBaselineAgent', () => {
  it('passes a fresh rule policy and the diagnoser, with no provider', async () => {
    const task = { id: 't', repeats: 1 } as TaskSpec;
    const close = vi.fn(() => Promise.resolve());
    const session = { close } as unknown as JourneySession;
    const diagnoser = { diagnose: () => Promise.resolve([]) };
    const seen: unknown[] = [];
    const agent = createBaselineAgent({
      diagnosedSessionFactory: () => Promise.resolve({ session, diagnoser }),
      runJourney: (o) => {
        seen.push(o.policy);
        expect(o.provider).toBeUndefined();
        expect(o.diagnoser).toBe(diagnoser);
        return Promise.resolve(makeJourneyResult({ taskId: 't', status: 'completed' }));
      },
    });
    expect(agent).toMatchObject({ provider: 'fake', model: 'baseline-rules' });
    await agent.run({ benchCase: {} as never, task, repeatIndex: 0 });
    await agent.run({ benchCase: {} as never, task, repeatIndex: 1 });
    expect(seen).toHaveLength(2);
    expect(seen[0]).not.toBe(seen[1]);
    expect(close).toHaveBeenCalledTimes(2);
  });
});
