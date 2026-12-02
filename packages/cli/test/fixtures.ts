import { DISCLAIMER, EMPTY_USAGE } from '@earshot/core/types';
import type { Finding, JourneyReport, JourneyResult, Report } from '@earshot/core/types';

export const finding: Finding = {
  barrierType: 'unannounced_error',
  symptom: 'no_progress',
  step: 7,
  confidence: 'high',
  wcag: ['3.3.1', '4.1.3'],
  cause: 'The form showed an error | but nothing was announced.',
  fixHint: 'Use role="alert".',
  evidence: { transcript: ['#6 activate -> Send, button'] },
  links: [],
};

export function result(over: Partial<JourneyResult> = {}): JourneyResult {
  return {
    taskId: 'contact-form',
    repeatIndex: 0,
    status: 'completed',
    provider: 'ollama',
    model: 'qwen3:4b-instruct',
    modelFallback: false,
    steps: [],
    findings: [],
    usage: { requests: 3, inputTokens: 100, outputTokens: 20, cachedRequests: 1 },
    success: { ok: true, matched: [true] },
    startedAt: '2026-12-02T10:00:00.000Z',
    finishedAt: '2026-12-02T10:01:00.000Z',
    ...over,
  };
}

export function journey(over: Partial<JourneyReport> = {}): JourneyReport {
  return {
    taskId: 'contact-form',
    goal: 'Send the contact form',
    verdict: 'completed',
    repeats: { total: 1, completed: 1, stuckSamePlace: 0 },
    findings: [],
    runs: [result()],
    ...over,
  };
}

export function report(journeys: JourneyReport[]): Report {
  return {
    schema: 'earshot.report/v1',
    generatedAt: '2026-12-02T10:02:00.000Z',
    tool: { name: 'earshot', version: '0.0.0' },
    provider: 'ollama',
    model: 'qwen3:4b-instruct',
    usage: { ...EMPTY_USAGE },
    journeys,
    disclaimer: DISCLAIMER,
  };
}
