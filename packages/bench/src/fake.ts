/**
 * Deterministic fake agents for tests and for a dry run of the whole pipeline.
 * No browser, no LLM, no network. Same input, same output.
 */
import {
  BARRIER_WCAG,
  EMPTY_USAGE,
  type AgentStep,
  type Barrier,
  type BarrierType,
  type Finding,
  type JourneyResult,
  type RunStatus,
  type Symptom,
} from '@earshot/core';
import type { AgentRunInput, AgentUnderTest } from './harness.ts';
import { BARRIER_FAMILY } from './match.ts';

const FIXED_TIME = '2026-12-02T00:00:00.000Z';

/** Small stable hash (FNV-1a), so "random" choices repeat exactly. */
export function stableHash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/** True for about 1 in `every` keys (never when `every` is 0). */
export function oneIn(every: number, key: string): boolean {
  return every > 0 && stableHash(key) % every === 0;
}

/** The symptom a stuck agent would most likely report for a barrier type. */
export function likelySymptom(type: BarrierType): Symptom {
  switch (BARRIER_FAMILY[type]) {
    case 'focus':
      return 'possible_focus_trap';
    case 'operable':
    case 'name':
      return 'silent_control';
    case 'announce':
      return 'false_completion';
    default:
      return 'no_progress';
  }
}

export function makeFinding(
  type: BarrierType,
  step: number,
  symptom = likelySymptom(type),
): Finding {
  return {
    barrierType: type,
    symptom,
    step,
    confidence: 'medium',
    wcag: [...BARRIER_WCAG[type]],
    cause: `Fake finding: ${type}`,
    fixHint: 'Fake agent: no fix hint.',
    evidence: { transcript: [] },
    links: [],
  };
}

export function makeSteps(count: number): AgentStep[] {
  return Array.from({ length: count }, (_, i) => ({
    n: i + 1,
    action: { name: 'read_next' as const },
    observation: { spoken: [] },
    ms: 0,
  }));
}

export interface FakeJourneyInput {
  taskId: string;
  repeatIndex?: number;
  status: RunStatus;
  findings?: Finding[];
  steps?: number;
  requests?: number;
  model?: string;
}

export function makeJourneyResult(input: FakeJourneyInput): JourneyResult {
  const ok = input.status === 'completed';
  const steps = input.steps ?? 10;
  return {
    taskId: input.taskId,
    repeatIndex: input.repeatIndex ?? 0,
    status: input.status,
    provider: 'fake',
    model: input.model ?? 'fake',
    modelFallback: false,
    steps: makeSteps(steps),
    findings: input.findings ?? [],
    usage: { ...EMPTY_USAGE, requests: input.requests ?? steps },
    success: { ok, matched: [ok] },
    startedAt: FIXED_TIME,
    finishedAt: FIXED_TIME,
  };
}

export interface OracleAgentOptions {
  model?: string;
  /** Miss about 1 in N seeded barriers (0 = never miss). */
  missEvery?: number;
  /** Add a false alarm to about 1 in N runs (0 = never). */
  falseAlarmEvery?: number;
  /** Fail about 1 in N clean runs (0 = never). */
  failCleanEvery?: number;
}

/**
 * An "oracle" fake: it reads the ground truth and answers almost right, with tunable,
 * deterministic mistakes. Useful to check the pipeline and the table end to end.
 * Its numbers say nothing about a real model.
 */
export function createOracleAgent(opts: OracleAgentOptions = {}): AgentUnderTest {
  const model = opts.model ?? 'oracle';
  return {
    provider: 'fake',
    model,
    run({ benchCase: c, repeatIndex }: AgentRunInput): Promise<JourneyResult> {
      const key = `${c.id}#${repeatIndex}`;
      const steps = 8 + (stableHash(key) % 17);
      const findings: Finding[] = c.barriers
        .filter((_b: Barrier, i) => !oneIn(opts.missEvery ?? 0, `${key}#miss${i}`))
        .map((b) => makeFinding(b.type, Math.max(1, steps - 2)));
      if (oneIn(opts.falseAlarmEvery ?? 0, `${key}#fa`)) {
        findings.push(makeFinding('unknown', 1, 'loop'));
      }
      const failClean = c.barriers.length === 0 && oneIn(opts.failCleanEvery ?? 0, `${key}#fail`);
      const status: RunStatus = c.completable && !failClean ? 'completed' : 'stuck';
      return Promise.resolve(
        makeJourneyResult({ taskId: c.id, repeatIndex, status, findings, steps, model }),
      );
    },
  };
}
