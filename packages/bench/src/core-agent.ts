/**
 * The real agent as an `AgentUnderTest`: the runner's journey session (builder A) plus
 * the agent loop (builder B), driven by any `LlmProvider` (free tiers, local model or
 * replay) or by a rule-based policy such as the `BaselineAgent` (no LLM at all).
 * Dependencies can be swapped, so this is testable without a browser.
 */
import {
  BaselineAgent,
  runJourney as coreRunJourney,
  type AgentPolicy,
  type RunJourneyOptions,
} from '@earshot/core/agent';
import { createDiagnosedSession } from '@earshot/core/runner';
import type {
  Diagnoser,
  JourneyResult,
  JourneySession,
  JourneySessionFactory,
  JourneySessionOptions,
  LlmProvider,
} from '@earshot/core';
import type { AgentUnderTest } from './harness.ts';

export type DiagnosedSessionFactory = (
  opts: JourneySessionOptions,
) => Promise<{ session: JourneySession; diagnoser?: Diagnoser }>;

export interface CoreAgentOptions {
  /** The LLM to ask. Give this or `policyFactory`. */
  provider?: LlmProvider;
  /** A fresh policy for each run (policies keep state). Used instead of `provider`. */
  policyFactory?: () => AgentPolicy;
  /**
   * A plain session factory (no diagnoser). When it is not given, the runner's
   * `createDiagnosedSession` is used, so findings get DOM and axe evidence.
   */
  sessionFactory?: JourneySessionFactory;
  /** Default: the runner's `createDiagnosedSession`. Ignored when `sessionFactory` is set. */
  diagnosedSessionFactory?: DiagnosedSessionFactory;
  /** Default: the agent loop's `runJourney`. */
  runJourney?: (opts: RunJourneyOptions) => Promise<JourneyResult>;
  headless?: boolean;
}

export function createCoreAgent(opts: CoreAgentOptions): AgentUnderTest {
  const { provider, policyFactory } = opts;
  const sample = policyFactory?.();
  const name = sample
    ? { provider: sample.provider, model: sample.model }
    : provider
      ? { provider: provider.kind, model: provider.model }
      : undefined;
  if (!name) throw new Error('bench: createCoreAgent needs a provider or a policyFactory');
  const run = opts.runJourney ?? coreRunJourney;
  const plain = opts.sessionFactory;
  const open: DiagnosedSessionFactory = plain
    ? async (o) => ({ session: await plain(o) })
    : (opts.diagnosedSessionFactory ?? createDiagnosedSession);
  return {
    ...name,
    async run({ task, repeatIndex }) {
      const { session, diagnoser } = await open({ task, headless: opts.headless ?? true });
      try {
        return await run({
          task,
          session,
          repeatIndex,
          ...(provider && !policyFactory ? { provider } : {}),
          ...(policyFactory ? { policy: policyFactory() } : {}),
          ...(diagnoser ? { diagnoser } : {}),
        });
      } finally {
        await session.close();
      }
    },
  };
}

/** The rule-based baseline agent: real browser and screen reader, no LLM, 0 requests. */
export function createBaselineAgent(
  opts: Omit<CoreAgentOptions, 'provider' | 'policyFactory'> = {},
): AgentUnderTest {
  return createCoreAgent({ ...opts, policyFactory: () => new BaselineAgent() });
}
