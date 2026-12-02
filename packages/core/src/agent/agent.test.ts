import { describe, expect, it } from 'vitest';
import {
  JourneyResultSchema,
  SR_COMMAND_NAMES,
  type AgentStep,
  type Diagnoser,
  type LlmChatRequest,
} from '../types.ts';
import { MemoryResponseCache } from '../providers/cache.ts';
import { CachedProvider, ReplayProvider } from '../providers/cached-provider.ts';
import { FakeClock } from '../providers/clock.ts';
import { LlmError } from '../providers/errors.ts';
import { ScriptedProvider, type ScriptStep } from '../providers/scripted.ts';
import { makeFinding } from '../report/findings.ts';
import { controlKey, goalWords, matchPlaceholder, nameWords, scoreControl } from './baseline.ts';
import { runBaselineJourney, runJourney } from './loop.ts';
import { maskSecrets } from './mask.ts';
import { AgentMemory } from './memory.ts';
import { parseToolCall } from './parse-action.ts';
import { buildUserPrompt } from './prompt.ts';
import { StuckDetector } from './stuck.ts';
import { contactSession, contactTask, SECRET_EMAIL } from './test-fixtures.ts';
import { AGENT_TOOL_NAMES, buildToolDefs } from './tools.ts';

const happyScript: ScriptStep[] = [
  { name: 'next_heading' },
  { name: 'next_form_field' },
  { name: 'type_text', text: '{{name}}' },
  { name: 'next_form_field' },
  { name: 'type_text', text: '{{email}}' },
  { name: 'next_button' },
  { name: 'activate' },
];

function allPromptText(p: ScriptedProvider): string {
  return p.requests
    .map((r: LlmChatRequest) => r.messages.map((m) => m.content).join('\n'))
    .join('\n');
}

describe('tools', () => {
  it('has one tool for every screen-reader command and the meta commands', () => {
    for (const n of SR_COMMAND_NAMES) expect(AGENT_TOOL_NAMES).toContain(n);
    expect(AGENT_TOOL_NAMES).toEqual(expect.arrayContaining(['note', 'done', 'give_up']));
    for (const t of buildToolDefs()) {
      expect(t.parameters.type).toBe('object');
      expect(t.description.length).toBeGreaterThan(5);
    }
  });
});

describe('parseToolCall', () => {
  const names = ['name', 'email'];
  it('accepts a valid call and drops null args', () => {
    const r = parseToolCall({ id: '1', name: 'next_heading', arguments: { level: null } }, names);
    expect(r).toEqual({ ok: true, action: { name: 'next_heading' } });
  });
  it('turns a string level into a number', () => {
    const r = parseToolCall({ id: '1', name: 'next_heading', arguments: { level: '2' } }, names);
    expect(r).toEqual({ ok: true, action: { name: 'next_heading', level: 2 } });
  });
  it('rejects unknown tools, bad enums and bad JSON', () => {
    expect(parseToolCall({ id: '1', name: 'click_xy', arguments: {} }, names).ok).toBe(false);
    expect(parseToolCall({ id: '1', name: 'press_key', arguments: { key: 'F5' } }, names).ok).toBe(
      false,
    );
    expect(
      parseToolCall({ id: '1', name: 'read_next', arguments: { _invalidJson: '{' } }, names).ok,
    ).toBe(false);
  });
  it('rejects unknown placeholders and lists the allowed ones', () => {
    const r = parseToolCall(
      { id: '1', name: 'type_text', arguments: { text: '{{phone}}' } },
      names,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain('{{email}}');
  });
});

describe('prompt', () => {
  it('masks secrets, shows only the window, and never shows cursor keys', () => {
    const steps: AgentStep[] = Array.from({ length: 20 }, (_, i) => ({
      n: i + 1,
      action: { name: 'read_next' },
      observation: { spoken: [`line ${i + 1} ${SECRET_EMAIL}`] },
      ms: 1,
      cursorKey: `KEY-${i}`,
    }));
    const text = buildUserPrompt({
      goal: 'Send a message',
      testData: { email: SECRET_EMAIL },
      memory: new AgentMemory(),
      startObservation: { spoken: ['page loaded, Contact'], event: 'page_loaded' },
      steps,
      stepsUsed: 20,
      maxSteps: 30,
      windowSize: 5,
    });
    expect(text).not.toContain(SECRET_EMAIL);
    expect(text).toContain('{{email}}');
    expect(text).not.toContain('KEY-');
    expect(text).toContain('#20 read_next');
    expect(text).not.toContain('#15 read_next');
    expect(text).toContain('Earlier: Steps 1-15');
  });
  it('maskSecrets masks the longest value first', () => {
    expect(maskSecrets('sam and sam@x.io', { user: 'sam', email: 'sam@x.io' })).toBe(
      '{{user}} and {{email}}',
    );
  });
});

describe('memory', () => {
  it('keeps at most 15 notes and resets headings on a new page', () => {
    const m = new AgentMemory();
    for (let i = 0; i < 20; i++) m.addNote(`note ${i}`);
    expect(m.notes).toHaveLength(15);
    expect(m.notes[0]).toBe('note 5');
    m.observe({ spoken: ['heading, A, level 1'] });
    expect(m.headings).toEqual(['heading, A, level 1']);
    m.observe({ spoken: ['page loaded, B'], event: 'page_loaded' });
    expect(m.headings).toEqual([]);
    expect(m.pages).toEqual(['page loaded, B']);
  });
});

function step(
  n: number,
  name: AgentStep['action']['name'],
  spoken: string[],
  cursorKey: string,
): AgentStep {
  return { n, action: { name } as AgentStep['action'], observation: { spoken }, ms: 1, cursorKey };
}

describe('StuckDetector', () => {
  it('finds a silent control after 2 activates with nothing new', () => {
    const d = new StuckDetector();
    expect(d.observe(step(1, 'next_button', ['Buy'], 'k1'))).toBeUndefined();
    expect(d.observe(step(2, 'activate', [], 'k1'))).toBeUndefined();
    expect(d.observe(step(3, 'activate', [], 'k1'))).toBe('silent_control');
    expect(d.stuckStep()).toBe(1);
  });
  it('finds a focus trap when Tab cycles over 2 items', () => {
    const d = new StuckDetector();
    const results = [];
    for (let i = 0; i < 6; i++) {
      const k = i % 2 === 0 ? 'a' : 'b';
      results.push(d.observe(step(i + 1, 'press_tab', [`item ${k}`], k)));
    }
    expect(results).toContain('possible_focus_trap');
  });
  it('calls repeated where_am_i a loop', () => {
    const d = new StuckDetector();
    d.observe(step(1, 'where_am_i', ['x'], 'k'));
    d.observe(step(2, 'where_am_i', ['x'], 'k'));
    expect(d.observe(step(3, 'where_am_i', ['x'], 'k'))).toBe('loop');
  });
  it('finds no progress after 10 steps with nothing new', () => {
    const d = new StuckDetector({ loopRepeats: 99 });
    d.prime(['old']);
    let s;
    for (let i = 0; i < 10; i++) s = d.observe(step(i + 1, 'read_previous', ['old'], `k${i}`));
    expect(s).toBe('no_progress');
  });
});

describe('runJourney with a scripted LLM', () => {
  it('completes the clean contact form, without leaking secrets or cursor keys', async () => {
    const provider = new ScriptedProvider(happyScript);
    const session = contactSession('clean');
    const r = await runJourney({ task: contactTask(), session, provider, clock: new FakeClock(0) });
    expect(r.status).toBe('completed');
    expect(r.success.ok).toBe(true);
    expect(r.findings).toEqual([]);
    expect(r.usage.requests).toBe(7);
    expect(r.steps).toHaveLength(7);
    expect(session.closed).toBe(1);
    expect(JourneyResultSchema.safeParse(r).success).toBe(true);
    const prompts = allPromptText(provider);
    expect(prompts).not.toContain(SECRET_EMAIL);
    expect(prompts).not.toContain('Sam Tester');
    expect(prompts).not.toMatch(/contact:\d|thanks:\d/);
    expect(prompts).toContain('{{email}}');
  });

  it('reports false completion when the agent says done but the check fails', async () => {
    const provider = new ScriptedProvider([...happyScript, { name: 'done', summary: 'I sent it' }]);
    const r = await runJourney({
      task: contactTask(),
      session: contactSession('unannounced-error'),
      provider,
    });
    expect(r.status).toBe('false_completion');
    expect(r.findings[0]?.barrierType).toBe('unannounced_error');
    expect(r.findings[0]?.wcag).toEqual(['3.3.1', '4.1.3']);
    expect(r.findings[0]?.confidence).toBe('low');
  });

  it('uses the diagnoser when given, and keeps WCAG from the fixed table', async () => {
    const diagnoser: Diagnoser = {
      diagnose: (input) =>
        Promise.resolve([
          {
            ...makeFinding({
              barrierType: 'unannounced_error',
              symptom: input.symptom,
              step: input.stuckStep,
              confidence: 'high',
              transcript: [],
              domNote: 'div.error without role=alert',
            }),
            wcag: ['1.1.1'], // a wrong list: must be replaced
          },
        ]),
    };
    const provider = new ScriptedProvider([...happyScript, { name: 'done', summary: 'ok' }]);
    const r = await runJourney({
      task: contactTask(),
      session: contactSession('unannounced-error'),
      provider,
      diagnoser,
    });
    expect(r.findings[0]?.confidence).toBe('high');
    expect(r.findings[0]?.wcag).toEqual(['3.3.1', '4.1.3']);
    expect(r.findings[0]?.evidence.diagnoser?.domNote).toContain('role=alert');
  });

  it('stops on give_up with an agent_gave_up finding', async () => {
    const provider = new ScriptedProvider([{ name: 'give_up', reason: 'no form', where: 'top' }]);
    const r = await runJourney({ task: contactTask(), session: contactSession(), provider });
    expect(r.status).toBe('stuck');
    expect(r.findings[0]?.symptom).toBe('agent_gave_up');
  });

  it('stops at max steps with budget_exhausted and no finding', async () => {
    const provider = new ScriptedProvider((_req, i) => ({
      name: i % 2 ? 'next_link' : 'previous_heading',
    }));
    const r = await runJourney({
      task: contactTask({ budget: { max_steps: 4 } }),
      session: contactSession(),
      provider,
      stuck: { noProgressSteps: 99, loopRepeats: 99 },
    });
    expect(r.status).toBe('budget_exhausted');
    expect(r.steps).toHaveLength(4);
    expect(r.findings).toEqual([]);
  });

  it('stops at the request budget', async () => {
    const provider = new ScriptedProvider(() => ({ name: 'note', text: 'thinking' }));
    const r = await runJourney({
      task: contactTask({ budget: { max_steps: 50, max_requests: 3 } }),
      session: contactSession(),
      provider,
    });
    expect(r.status).toBe('budget_exhausted');
    expect(r.usage.requests).toBe(3);
  });

  it('shows a bad reply to the model, then stops after 3 bad replies in a row', async () => {
    const provider = new ScriptedProvider([
      { text: 'I think I will read the page.' },
      { toolCall: { name: 'press_key', arguments: { key: 'F5' } } },
      { toolCall: { name: 'fly', arguments: {} } },
    ]);
    const r = await runJourney({ task: contactTask(), session: contactSession(), provider });
    expect(r.status).toBe('error');
    expect(r.error).toContain('3 bad replies');
    expect(provider.requests[1]?.messages[1]?.content).toContain('You did not call a tool');
  });

  it('falls back to a second provider after 3 errors in a row', async () => {
    const err = { error: new LlmError('network', 'down') };
    const primary = new ScriptedProvider([err, err, err], 'primary-model');
    const fallback = new ScriptedProvider(happyScript, 'fallback-model');
    const r = await runJourney({
      task: contactTask(),
      session: contactSession(),
      provider: primary,
      fallbackProvider: fallback,
    });
    expect(r.status).toBe('completed');
    expect(r.modelFallback).toBe(true);
    expect(r.model).toBe('primary-model');
  });

  it('detects a focus trap on the trap variant', async () => {
    const provider = new ScriptedProvider(() => ({ name: 'press_tab' }));
    const r = await runJourney({ task: contactTask(), session: contactSession('trap'), provider });
    expect(r.status).toBe('stuck');
    expect(r.findings[0]?.barrierType).toBe('focus_trap');
    expect(r.findings[0]?.wcag).toEqual(['2.1.2']);
  });

  it('replays a recorded run with zero requests', async () => {
    const cache = new MemoryResponseCache();
    const recorder = new CachedProvider(new ScriptedProvider(happyScript, 'm1'), cache);
    const first = await runJourney({
      task: contactTask(),
      session: contactSession(),
      provider: recorder,
    });
    expect(first.usage.requests).toBe(7);
    const replay = new ReplayProvider('m1', cache);
    const second = await runJourney({
      task: contactTask(),
      session: contactSession(),
      provider: replay,
    });
    expect(second.status).toBe('completed');
    expect(second.usage.requests).toBe(0);
    expect(second.usage.cachedRequests).toBe(7);
    expect(second.steps.map((s) => s.action)).toEqual(first.steps.map((s) => s.action));
  });

  it('ends with status error on a replay cache miss', async () => {
    const r = await runJourney({
      task: contactTask(),
      session: contactSession(),
      provider: new ReplayProvider('m1', new MemoryResponseCache()),
    });
    expect(r.status).toBe('error');
    expect(r.error).toContain('cache_miss');
  });
});

describe('BaselineAgent', () => {
  it('matches placeholder names to spoken labels', () => {
    expect(nameWords('firstName')).toEqual(['first', 'name']);
    expect(matchPlaceholder('textbox, Email, required', ['name', 'email'])).toBe('email');
    expect(matchPlaceholder('textbox, First name', ['name', 'first_name'])).toBe('first_name');
  });

  it('scores controls against the goal and ignores toggle state', () => {
    const goal = goalWords('Add the blue mug to your cart, then open the cart.');
    expect(goal).toEqual(['blue', 'cart', 'open']);
    const blue = scoreControl('button, Add Blue mug to cart', goal, false);
    const red = scoreControl('button, Add Red mug to cart', goal, false);
    expect(blue).toBeGreaterThan(red);
    expect(scoreControl('button, Close', goal, false)).toBe(0);
    expect(controlKey('button, How do I return an item?, 1 control, not expanded')).toBe(
      controlKey('button, How do I return an item?, 1 control, expanded'),
    );
  });

  it('completes the clean contact form with no LLM', async () => {
    const session = contactSession('clean');
    const r = await runBaselineJourney({ task: contactTask(), session });
    expect(r.status).toBe('completed');
    expect(r.usage.requests).toBe(0);
    expect(r.model).toBe('baseline-rules');
    expect(session.state.values['contact:3']).toBe('{{email}}');
  });

  it('cannot find a div-as-button and gives up', async () => {
    const r = await runBaselineJourney({
      task: contactTask(),
      session: contactSession('div-button'),
    });
    expect(r.status).toBe('stuck');
    expect(r.findings[0]?.symptom).toBe('agent_gave_up');
  });

  it('follows a link that matches the goal when there is no test data', async () => {
    const task = contactTask({ goal: 'Open the privacy policy.', test_data: {} });
    const session = contactSession('clean');
    const r = await runBaselineJourney({ task, session });
    // It scans the links and buttons, goes back to the best match and activates it first.
    const names = r.steps.map((s) => s.action.name);
    const activateAt = names.indexOf('activate');
    expect(activateAt).toBeGreaterThan(0);
    expect(r.steps[activateAt - 1]?.observation.spoken.join(' ')).toContain('Privacy policy');
  });
});
