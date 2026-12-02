import { describe, expect, it } from 'vitest';
import { BARRIER_WCAG, FindingSchema } from '../../types.ts';
import type { AgentStep, TaskSpec } from '../../types.ts';
import {
  buildFinding,
  classifyBarrier,
  createRuleDiagnoser,
  transcriptAround,
  wcagLink,
} from '../diagnoser.ts';
import { buildDomNote, summarizeAxe } from '../inspector.ts';
import type { ElementFacts, FailureEvidence } from '../inspector.ts';

const element = (over: Partial<ElementFacts> = {}): ElementFacts => ({
  tag: 'div',
  role: null,
  name: 'Join',
  html: '<div>Join</div>',
  tabIndex: -1,
  nativeInteractive: false,
  looksClickable: false,
  insideDialog: false,
  ...over,
});

const evidence = (over: Partial<FailureEvidence> = {}): FailureEvidence => ({
  reason: 'test',
  url: 'http://x.test/',
  title: 'X',
  cursor: null,
  focused: null,
  page: {
    liveRegions: 1,
    headings: 2,
    landmarks: 1,
    invalidFields: 0,
    unlabeledFields: 0,
    fakeButtons: 0,
    openDialogs: 0,
    focusInsideDialog: false,
    iframes: 0,
  },
  ariaSnapshot: '',
  axe: [],
  domNote: '',
  ...over,
});

const task: TaskSpec = {
  id: 't',
  goal: 'g',
  startUrl: 'http://x.test/',
  testData: {},
  success: { mode: 'all', conditions: [] },
  maxSteps: 10,
  budget: { maxSteps: 10, maxMinutes: 1 },
  safety: { allowedOrigins: [], forbidActivateNames: [] },
  repeats: 1,
};

const steps: AgentStep[] = [1, 2, 3, 4, 5].map((n) => ({
  n,
  action: { name: 'activate' },
  observation: { spoken: n === 4 ? [] : [`line ${n}`] },
  ms: 10,
}));

describe('classifyBarrier', () => {
  it('maps a focus trap symptom to focus_trap', () => {
    expect(classifyBarrier('possible_focus_trap', evidence()).barrierType).toBe('focus_trap');
  });

  it('finds a clickable div that is not a button', () => {
    const cls = classifyBarrier(
      'silent_control',
      evidence({ cursor: element({ looksClickable: true }) }),
    );
    expect(cls).toMatchObject({ barrierType: 'div_as_button', confidence: 'medium' });
  });

  it('finds a button without a name', () => {
    const cls = classifyBarrier(
      'silent_control',
      evidence({ cursor: element({ tag: 'button', name: '', nativeInteractive: true }) }),
    );
    expect(cls.barrierType).toBe('icon_button_no_name');
  });

  it('finds a dialog that did not get focus', () => {
    const e = evidence();
    e.page.openDialogs = 1;
    expect(classifyBarrier('no_progress', e).barrierType).toBe('modal_no_focus');
  });

  it('puts page evidence (labels, nameless buttons, fake buttons) before vague symptoms', () => {
    const unlabeled = evidence();
    unlabeled.page.unlabeledFields = 2;
    unlabeled.page.invalidFields = 2;
    // The errors come from fields the agent could not identify, so the label is the cause.
    expect(classifyBarrier('false_completion', unlabeled).barrierType).toBe('unlabeled_input');
    expect(
      classifyBarrier(
        'agent_gave_up',
        evidence({ axe: [{ id: 'button-name', impact: 'critical', help: 'h', targets: [] }] }),
      ).barrierType,
    ).toBe('icon_button_no_name');
    const fake = evidence();
    fake.page.fakeButtons = 1;
    expect(classifyBarrier('false_completion', fake)).toMatchObject({
      barrierType: 'div_as_button',
      confidence: 'low',
    });
  });

  it('splits false completion into error and status barriers', () => {
    const e = evidence();
    e.page.invalidFields = 2;
    e.page.liveRegions = 0;
    expect(classifyBarrier('false_completion', e)).toMatchObject({
      barrierType: 'unannounced_error',
      confidence: 'medium',
    });
    expect(classifyBarrier('false_completion', evidence()).barrierType).toBe('unannounced_status');
  });

  it('uses axe and page facts for labels and headings, then falls back to unknown', () => {
    expect(
      classifyBarrier(
        'loop',
        evidence({ axe: [{ id: 'label', impact: 'critical', help: 'h', targets: [] }] }),
      ).barrierType,
    ).toBe('unlabeled_input');
    const noHeadings = evidence();
    noHeadings.page.headings = 0;
    expect(classifyBarrier('no_progress', noHeadings).barrierType).toBe('missing_headings');
    expect(classifyBarrier('budget_exhausted', evidence())).toMatchObject({
      barrierType: 'unknown',
      confidence: 'low',
    });
  });
});

describe('buildFinding', () => {
  it('uses the fixed WCAG table, W3C links and the transcript around the stuck step', () => {
    const finding = buildFinding(
      { task, symptom: 'silent_control', steps, stuckStep: 4 },
      evidence({ cursor: element({ looksClickable: true }), domNote: 'note' }),
    );
    expect(FindingSchema.parse(finding)).toEqual(finding);
    expect(finding.wcag).toEqual([...BARRIER_WCAG.div_as_button]);
    expect(finding.links).toEqual([wcagLink('2.1.1'), wcagLink('4.1.2')]);
    expect(finding.evidence.transcript).toEqual([
      '#1 activate -> line 1',
      '#2 activate -> line 2',
      '#3 activate -> line 3',
      '#4 activate -> (silence)',
      '#5 activate -> line 5',
    ]);
    expect(finding.evidence.diagnoser?.domNote).toBe('note');
  });

  it('gives transcript windows that stay inside the run', () => {
    expect(transcriptAround(steps, 1)).toHaveLength(2);
  });

  it('asks the evidence source only when diagnose is called', async () => {
    let calls = 0;
    const d = createRuleDiagnoser({
      collectFailureEvidence: (reason) => {
        calls += 1;
        return Promise.resolve(evidence({ reason }));
      },
    });
    expect(calls).toBe(0);
    const findings = await d.diagnose({ task, symptom: 'loop', steps, stuckStep: 3 });
    expect(calls).toBe(1);
    expect(findings).toHaveLength(1);
  });
});

describe('inspector helpers', () => {
  it('writes a plain DOM note', () => {
    const e = evidence({
      cursor: element({ looksClickable: true }),
      lastActionError: 'click failed: timeout',
    });
    e.page.unlabeledFields = 1;
    const note = buildDomNote(e);
    expect(note).toContain('Stopped on <div> (no role) with "Join".');
    expect(note).toContain('not a button or link');
    expect(note).toContain('1 form field(s) have no label.');
    expect(note).toContain('click failed');
    expect(buildDomNote(evidence())).toMatch(/No clear DOM problem/);
  });

  it('summarizes axe violations', () => {
    const out = summarizeAxe([
      {
        id: 'label',
        impact: 'critical',
        help: 'Form elements must have labels',
        nodes: [{ target: ['#a'] }, { target: [['iframe', '#b']] }],
      },
      { id: 'x', impact: 'weird', help: 'h', nodes: [] },
    ]);
    expect(out).toEqual([
      {
        id: 'label',
        impact: 'critical',
        help: 'Form elements must have labels',
        targets: ['#a', 'iframe #b'],
      },
      { id: 'x', impact: null, help: 'h', targets: [] },
    ]);
  });
});
