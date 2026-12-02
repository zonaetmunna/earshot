/**
 * Agent loop (owner: builder B).
 * Prompt builder, tool schema, memory, stuck detector, request/token ledger.
 *
 * FIREWALL: never import playwright, @guidepup/*, axe-core or ../runner here.
 * ESLint enforces this (see eslint.config.js).
 *
 * Stub: replace with the real implementation. Keep the exported names.
 */
import type { JourneyResult, JourneySession, LlmProvider, TaskSpec } from '../types.ts';

export interface RunJourneyOptions {
  task: TaskSpec;
  session: JourneySession;
  provider: LlmProvider;
  repeatIndex?: number;
}

export function runJourney(_opts: RunJourneyOptions): Promise<JourneyResult> {
  return Promise.reject(new Error('agent: runJourney is not implemented yet'));
}
