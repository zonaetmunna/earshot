import { describe, expect, it } from 'vitest';
import type { AgentStep, Finding } from '../lib/contract.ts';
import { actionLabel, verdictText } from '../lib/format.ts';
import { stuckIndex, stuckStep, toReplayItems, utteranceText } from '../lib/transcript.ts';
import { wcagLink } from '../lib/wcag.ts';

const step = (n: number, action: AgentStep['action'], spoken: string[]): AgentStep => ({
  n,
  action,
  observation: { spoken },
  ms: 100,
});

const finding = { step: 2 } as Finding;

describe('toReplayItems', () => {
  const items = toReplayItems({
    steps: [
      step(1, { name: 'next_form_field' }, ['Email, edit text']),
      step(2, { name: 'activate' }, []),
      {
        ...step(3, { name: 'next_button' }, []),
        observation: { spoken: [], event: 'no_more_items' },
      },
    ],
    findings: [finding],
  });

  it('marks the stuck step and labels commands', () => {
    expect(items.map((i) => i.stuck)).toEqual([false, true, false]);
    expect(items[0]?.command).toBe('Next form field');
    expect(stuckIndex(items)).toBe(1);
    expect(items[2]?.event).toBe('no more items');
  });

  it('builds the text to read aloud', () => {
    expect(utteranceText(items[0]!, true)).toBe('Step 1. Next form field. Heard: Email, edit text');
    expect(utteranceText(items[0]!, false)).toBe('Email, edit text');
    expect(utteranceText(items[1]!, false)).toBe('(silence)');
    expect(utteranceText(items[2]!, false)).toBe('(no more items)');
  });

  it('uses the earliest finding as the stuck step', () => {
    expect(stuckStep({ findings: [{ step: 9 } as Finding, { step: 4 } as Finding] })).toBe(4);
    expect(stuckStep({ findings: [] })).toBeUndefined();
  });
});

describe('labels', () => {
  it('formats actions and verdicts', () => {
    expect(actionLabel({ name: 'type_text', text: '{{email}}' })).toBe('Type "{{email}}"');
    expect(actionLabel({ name: 'list_elements', kind: 'form_fields' })).toBe('List form fields');
    expect(actionLabel({ name: 'next_heading', level: 2 })).toBe('Next heading (level 2)');
    expect(
      verdictText({ verdict: 'flaky', repeats: { total: 3, completed: 2, stuckSamePlace: 1 } }),
    ).toBe('Flaky (1 of 3 stuck)');
  });

  it('links WCAG criteria to the W3C Understanding pages', () => {
    expect(wcagLink('4.1.3')).toEqual({
      id: '4.1.3',
      label: '4.1.3 Status Messages (Level AA)',
      href: 'https://www.w3.org/WAI/WCAG22/Understanding/status-messages',
    });
  });
});
