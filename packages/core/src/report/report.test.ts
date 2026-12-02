import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BARRIER_TYPES,
  BARRIER_WCAG,
  DISCLAIMER,
  EMPTY_USAGE,
  ReportSchema,
  WCAG_CRITERIA,
  type Finding,
  type JourneyResult,
  type RunStatus,
} from '../types.ts';
import { BARRIER_INFO, SYMPTOM_GUESS } from './barriers.ts';
import { findingFromSymptom, makeFinding, normaliseFinding } from './findings.ts';
import { buildJourneyReport, mergeFindings } from './journey-report.ts';
import { cell, renderMarkdown } from './markdown.ts';
import { buildReport, writeReportFiles } from './run-report.ts';
import { WCAG_INFO } from './wcag.ts';

function finding(barrierType: Finding['barrierType'], step = 5): Finding {
  return makeFinding({
    barrierType,
    symptom: 'false_completion',
    step,
    confidence: 'medium',
    transcript: [`#${step} activate -> "Send, button"`],
  });
}

function run(status: RunStatus, findings: Finding[] = [], i = 0): JourneyResult {
  return {
    taskId: 'contact-form',
    repeatIndex: i,
    status,
    provider: 'ollama',
    model: 'qwen3:4b-instruct',
    modelFallback: false,
    steps: [],
    findings,
    usage: { ...EMPTY_USAGE, requests: 10, inputTokens: 1000, outputTokens: 50 },
    success: { ok: status === 'completed', matched: [status === 'completed'] },
    startedAt: '2026-12-02T10:00:00.000Z',
    finishedAt: '2026-12-02T10:01:00.000Z',
  };
}

describe('fixed tables', () => {
  it('has WCAG info for every criterion and text for every barrier type', () => {
    for (const c of WCAG_CRITERIA)
      expect(WCAG_INFO[c].url).toMatch(/^https:\/\/www\.w3\.org\/WAI\/WCAG22\//);
    for (const b of BARRIER_TYPES) {
      expect(BARRIER_INFO[b].fixHint.length).toBeGreaterThan(10);
      expect(BARRIER_INFO[b].fixHint).not.toContain('—'); // no em dashes
    }
  });

  it('builds findings with WCAG from BARRIER_WCAG only', () => {
    const f = finding('unlabeled_input');
    expect(f.wcag).toEqual([...BARRIER_WCAG.unlabeled_input]);
    expect(f.links).toContain(WCAG_INFO['3.3.2'].url);
    const tampered = { ...f, wcag: ['1.1.1' as const], fixHint: 'from an LLM' };
    expect(normaliseFinding(tampered).wcag).toEqual([...BARRIER_WCAG.unlabeled_input]);
    expect(normaliseFinding(tampered).fixHint).toBe(BARRIER_INFO.unlabeled_input.fixHint);
  });

  it('makes no finding for budget, time and safety symptoms', () => {
    expect(SYMPTOM_GUESS.budget_exhausted).toBeUndefined();
    expect(findingFromSymptom('timeout', [], 3)).toBeUndefined();
    expect(findingFromSymptom('silent_control', [], 3)?.barrierType).toBe('div_as_button');
  });
});

describe('buildJourneyReport', () => {
  it('all completed -> completed', () => {
    const j = buildJourneyReport([run('completed'), run('completed', [], 1)], {
      goal: 'Send a message',
    });
    expect(j.verdict).toBe('completed');
    expect(j.goal).toBe('Send a message');
    expect(j.repeats).toEqual({ total: 2, completed: 2, stuckSamePlace: 0 });
  });

  it('3/3 stuck at the same place -> stuck, finding confirmed (high)', () => {
    const runs = [0, 1, 2].map((i) =>
      run('false_completion', [finding('unannounced_error', 20 + i)], i),
    );
    const j = buildJourneyReport(runs);
    expect(j.verdict).toBe('stuck');
    expect(j.repeats.stuckSamePlace).toBe(3);
    expect(j.findings).toHaveLength(1);
    expect(j.findings[0]?.confidence).toBe('high');
  });

  it('1 of 3 stuck -> flaky, finding low', () => {
    const j = buildJourneyReport([
      run('completed'),
      run('stuck', [finding('unlabeled_input')], 1),
      run('completed', [], 2),
    ]);
    expect(j.verdict).toBe('flaky');
    expect(j.findings[0]?.confidence).toBe('low');
  });

  it('all errors -> error; mixed task ids are refused; empty is refused', () => {
    expect(buildJourneyReport([run('error')]).verdict).toBe('error');
    expect(buildJourneyReport([run('not_testable')]).verdict).toBe('not_testable');
    expect(() => buildJourneyReport([run('error'), { ...run('error'), taskId: 'x' }])).toThrow(
      /same taskId/,
    );
    expect(() => buildJourneyReport([])).toThrow(/at least one run/);
  });

  it('a single run keeps its own confidence', () => {
    expect(mergeFindings([run('stuck', [finding('focus_trap')])])[0]?.confidence).toBe('medium');
  });
});

describe('buildReport and renderMarkdown', () => {
  const journeys = [
    buildJourneyReport(
      [0, 1, 2].map((i) => run('false_completion', [finding('unannounced_error', 27)], i)),
      { goal: 'Send a message' },
    ),
    buildJourneyReport([run('completed')].map((r) => ({ ...r, taskId: 'check|out' }))),
  ];

  it('builds a valid run.json with the disclaimer and summed usage', () => {
    const report = buildReport({
      journeys,
      toolVersion: '0.1.0',
      generatedAt: new Date('2026-12-02T12:00:00Z'),
    });
    expect(ReportSchema.safeParse(report).success).toBe(true);
    expect(report.disclaimer).toBe(DISCLAIMER);
    expect(report.usage.requests).toBe(40);
    expect(report.model).toBe('qwen3:4b-instruct');
  });

  it('renders the PR comment table, escaping pipes', () => {
    const md = renderMarkdown(buildReport({ journeys, toolVersion: '0.1.0' }), {
      detailsUrl: 'https://x/run/1',
    });
    expect(md).toContain('### Earshot journey check (triage, not certification)');
    expect(md).toContain(
      '| contact-form | Stuck | step 27 | Unannounced error | 3.3.1 4.1.3 | 3/3 |',
    );
    expect(md).toContain('| check\\|out | Completed | - | - | - | 1/1 |');
    expect(md).toContain('Details and audio replay: https://x/run/1');
    expect(md).toContain('[3.3.1 Error Identification]');
    expect(md).toContain('role="alert"');
    expect(md).toContain(DISCLAIMER);
    expect(md).not.toContain('—');
    expect(cell('a\nb|c')).toBe('a b\\|c');
  });

  it('writes run.json and report.md', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'earshot-report-'));
    try {
      const paths = await writeReportFiles(buildReport({ journeys, toolVersion: '0.1.0' }), dir);
      const json = JSON.parse(await readFile(paths.json, 'utf8')) as unknown;
      expect(ReportSchema.safeParse(json).success).toBe(true);
      expect(await readFile(paths.markdown, 'utf8')).toContain('contact-form');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
