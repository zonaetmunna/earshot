import type { Barrier, BenchmarkCase, BenchmarkResult, Finding, RunStatus } from '@earshot/core';
import { makeFinding, makeJourneyResult } from '../src/fake.ts';
import { journeyToResult } from '../src/harness.ts';

export function bcase(id: string, barriers: Barrier[] = [], completable?: boolean): BenchmarkCase {
  return {
    id,
    flow: id.split('--')[0] ?? id,
    variant: barriers.length === 0 ? 'clean' : 'barrier',
    taskFile: `tasks/${id}.yaml`,
    completable: completable ?? !barriers.some((b) => b.kind === 'blocking'),
    barriers,
  };
}

export function barrier(type: Barrier['type'], kind: Barrier['kind'] = 'blocking'): Barrier {
  return { type, kind, wcag: [] };
}

export const AGENT = { provider: 'fake' as const, model: 'test-model' };

export function agentRun(
  c: BenchmarkCase,
  repeatIndex: number,
  status: RunStatus,
  steps: number,
  findings: Finding[] = [],
): BenchmarkResult {
  return journeyToResult(
    c,
    AGENT,
    makeJourneyResult({ taskId: c.id, repeatIndex, status, steps, findings, requests: steps }),
  );
}

export const f = makeFinding;
