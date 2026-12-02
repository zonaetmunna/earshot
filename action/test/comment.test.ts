import { describe, expect, it } from 'vitest';
import { DISCLAIMER } from '@earshot/core/types';
import type { Finding, JourneyReport, Report } from '@earshot/core/types';
import {
  MAX_COMMENT_LENGTH,
  escapeCell,
  formatErrorComment,
  formatPrComment,
  stickyMarker,
} from '../src/comment.ts';

const finding: Finding = {
  barrierType: 'unannounced_error',
  symptom: 'no_progress',
  step: 27,
  confidence: 'high',
  wcag: ['3.3.1', '4.1.3'],
  cause: "After 'Send' the form showed an error | nothing was announced.",
  fixHint: 'Use <div role="alert">.',
  evidence: { transcript: ['#26 activate -> Send, button', '#27 read_next -> end of form'] },
  links: [],
};

function journey(over: Partial<JourneyReport>): JourneyReport {
  return {
    taskId: 'checkout',
    goal: 'Buy the item',
    verdict: 'completed',
    repeats: { total: 3, completed: 3, stuckSamePlace: 0 },
    findings: [],
    runs: [],
    ...over,
  };
}

function report(journeys: JourneyReport[]): Report {
  return {
    schema: 'earshot.report/v1',
    generatedAt: '2026-12-02T10:00:00.000Z',
    tool: { name: 'earshot', version: '0.0.0' },
    provider: 'github-models',
    model: 'openai/gpt-4.1-mini',
    usage: { requests: 40, inputTokens: 50000, outputTokens: 1200, cachedRequests: 5 },
    journeys,
    disclaimer: DISCLAIMER,
  };
}

describe('formatPrComment', () => {
  const r = report([
    journey({
      taskId: 'contact-form',
      goal: 'Send the form',
      verdict: 'stuck',
      repeats: { total: 3, completed: 0, stuckSamePlace: 3 },
      findings: [finding],
    }),
    journey({}),
    journey({
      taskId: 'sign-up',
      verdict: 'flaky',
      repeats: { total: 3, completed: 2, stuckSamePlace: 1 },
    }),
  ]);
  const body = formatPrComment(r, { detailsUrl: 'https://github.com/o/r/actions/runs/1' });

  it('starts with the hidden sticky marker', () => {
    expect(body.startsWith(stickyMarker())).toBe(true);
    expect(stickyMarker('nightly')).toBe('<!-- earshot-sticky-comment:nightly -->');
  });

  it('has one table row per journey, in the DESIGN.md 5.3 shape', () => {
    expect(body).toContain(
      '| contact-form | Stuck | step 27 | Unannounced error | 3.3.1 4.1.3 | 0/3 |',
    );
    expect(body).toContain('| checkout | Completed | - | - | - | 3/3 |');
    expect(body).toContain('| sign-up | Flaky (1/3 stuck) | - | - | - | 2/3 |');
    expect(body).toContain('2 of 3 journeys did not complete cleanly.');
  });

  it('explains the barrier in a details block and escapes HTML and pipes', () => {
    expect(body).toContain(
      '<summary><strong>contact-form</strong>: Unannounced error at step 27 (high confidence)</summary>',
    );
    expect(body).toContain('error \\| nothing');
    expect(body).toContain('&lt;div role="alert"&gt;');
    expect(body).toContain('    #27 read_next -> end of form');
  });

  it('counts requests and tokens, not dollars, and always has the disclaimer', () => {
    expect(body).toContain(
      'Requests: 40 (5 from cache) · Tokens: 51200 · Model: openai/gpt-4.1-mini (github-models)',
    );
    expect(body).toContain(
      '[Details, transcripts and audio replay](https://github.com/o/r/actions/runs/1)',
    );
    expect(body).not.toContain('$');
    expect(body).toContain('Triage, not certification.');
  });

  it('says so when everything completed', () => {
    expect(formatPrComment(report([journey({})]))).toContain('All 1 journeys completed.');
  });

  it('stays under the GitHub size limit and keeps the marker', () => {
    const many = Array.from({ length: 400 }, (_, i) =>
      journey({
        taskId: `task-${i}`,
        verdict: 'stuck',
        findings: [{ ...finding, cause: 'x'.repeat(500) }],
      }),
    );
    const long = formatPrComment(report(many));
    expect(long.length).toBeLessThanOrEqual(MAX_COMMENT_LENGTH);
    expect(long.startsWith(stickyMarker())).toBe(true);
    expect(long).toContain('Details were left out');
    expect(long).toContain('| task-399 | Stuck |');

    const huge = formatPrComment(
      report(Array.from({ length: 2000 }, (_, i) => journey({ taskId: `task-${i}` }))),
    );
    expect(huge.length).toBeLessThanOrEqual(MAX_COMMENT_LENGTH);
    expect(huge.startsWith(stickyMarker())).toBe(true);
    expect(huge).toContain('The comment was too long and was cut.');
  });
});

describe('formatErrorComment', () => {
  it('keeps the marker and does not break the code block', () => {
    const body = formatErrorComment('boom ``` inside', { commentId: 'x' });
    expect(body.startsWith(stickyMarker('x'))).toBe(true);
    expect(body.match(/```/g)).toHaveLength(2);
  });
});

describe('escapeCell', () => {
  it('flattens new lines', () => {
    expect(escapeCell('a\nb|c')).toBe('a b\\|c');
  });
});
