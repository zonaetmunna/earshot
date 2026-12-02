import {
  EMPTY_USAGE,
  JourneyResultSchema,
  isSrCommand,
  stepCost,
  type AgentStep,
  type Diagnoser,
  type Finding,
  type JourneyResult,
  type JourneySession,
  type LlmProvider,
  type LlmUsage,
  type RunStatus,
  type SrObservation,
  type SuccessResult,
  type Symptom,
  type TaskSpec,
} from '../types.ts';
import { systemClock, type Clock } from '../providers/clock.ts';
import { LlmError, isLlmError } from '../providers/errors.ts';
import { addUsage } from '../providers/ledger.ts';
import { findingFromSymptom, normaliseFinding } from '../report/findings.ts';
import { BaselineAgent } from './baseline.ts';
import { AgentMemory } from './memory.ts';
import {
  LlmPolicy,
  type AgentPolicy,
  type LlmPolicyOptions,
  type PolicyContext,
} from './policy.ts';
import { StuckDetector, type StuckConfig } from './stuck.ts';

export interface RunJourneyOptions {
  task: TaskSpec;
  session: JourneySession;
  /** The LLM to ask. Needed unless `policy` is given. */
  provider?: LlmProvider;
  repeatIndex?: number;
  /** Use this policy instead of asking `provider` (for example a `BaselineAgent`). */
  policy?: AgentPolicy;
  /** Switch to this provider after 3 errors in a row. The run gets `modelFallback: true`. */
  fallbackProvider?: LlmProvider;
  /** Runner-side diagnoser. Without it, findings are low-confidence guesses from the symptom. */
  diagnoser?: Diagnoser;
  llm?: LlmPolicyOptions;
  stuck?: Partial<StuckConfig>;
  /**
   * Check the task's success condition after `activate`, `press_key` and page loads, and
   * finish early when it holds. Default true. The agent never sees this check.
   */
  autoSuccessCheck?: boolean;
  /** Close the session at the end. Default true (close is safe to call twice). */
  closeSession?: boolean;
  clock?: Clock;
  signal?: AbortSignal;
}

/** Errors in a row before we fall back or stop. */
const MAX_CONSECUTIVE_ERRORS = 3;
/** Safety blocks before we stop. */
const MAX_SAFETY_BLOCKS = 3;

interface Outcome {
  status: RunStatus;
  symptom?: Symptom;
  error?: string;
}

/** Remove the cursor key: policies (and so prompts) must never see it. */
function forPolicy(step: AgentStep): AgentStep {
  const { cursorKey: _hidden, ...rest } = step;
  return rest;
}

function failedSuccess(task: TaskSpec): SuccessResult {
  return { ok: false, matched: task.success.conditions.map(() => false) };
}

/**
 * The agent loop: observe spoken lines, choose one command, act, repeat.
 * Stops on success, `done`, `give_up`, a stuck symptom, or a budget limit.
 */
export async function runJourney(opts: RunJourneyOptions): Promise<JourneyResult> {
  const { task, session } = opts;
  const clock = opts.clock ?? systemClock;
  const startedAt = new Date(clock.now());
  const startMs = clock.now();
  if (!opts.policy && !opts.provider)
    throw new Error('agent: runJourney needs a provider or a policy');
  let policy: AgentPolicy = opts.policy ?? new LlmPolicy(opts.provider as LlmProvider, opts.llm);
  const primary = { provider: policy.provider, model: policy.model };
  let modelFallback = false;

  const placeholders = Object.keys(task.testData);
  const memory = new AgentMemory();
  const detector = new StuckDetector({ ...policy.stuckConfig, ...opts.stuck });
  const steps: AgentStep[] = [];
  let usage: LlmUsage = { ...EMPTY_USAGE };
  let stepsUsed = 0;
  let success: SuccessResult = failedSuccess(task);
  let outcome: Outcome | undefined;

  const checkSuccess = async (): Promise<SuccessResult> => {
    success = await session.checkSuccess();
    return success;
  };

  try {
    const startObs = await session.start(task.startUrl);
    let lastObs: SrObservation = startObs;
    memory.observe(startObs);
    detector.prime(startObs.spoken);
    if (startObs.event === 'not_testable') outcome = { status: 'not_testable' };

    let consecutiveErrors = 0;
    let problem: string | undefined;
    let safetyBlocks = 0;

    while (!outcome) {
      if (opts.signal?.aborted) {
        outcome = { status: 'error', error: 'aborted' };
        break;
      }
      if (stepsUsed >= task.budget.maxSteps) {
        outcome = { status: 'budget_exhausted', symptom: 'budget_exhausted' };
        break;
      }
      if (clock.now() - startMs >= task.budget.maxMinutes * 60_000) {
        outcome = { status: 'budget_exhausted', symptom: 'timeout' };
        break;
      }
      const { maxRequests, maxTokens } = task.budget;
      if (
        (maxRequests !== undefined && usage.requests >= maxRequests) ||
        (maxTokens !== undefined && usage.inputTokens + usage.outputTokens >= maxTokens)
      ) {
        outcome = { status: 'budget_exhausted', symptom: 'budget_exhausted' };
        break;
      }

      const t0 = clock.now();
      const ctx: PolicyContext = {
        goal: task.goal,
        placeholders,
        startObservation: startObs,
        steps: steps.map(forPolicy),
        lastObservation: lastObs,
        memory,
        stepsUsed,
        maxSteps: task.budget.maxSteps,
        ...(problem !== undefined ? { problem } : {}),
      };

      let decision;
      try {
        decision = await policy.decide(ctx, opts.signal);
      } catch (e) {
        const err = isLlmError(e)
          ? e
          : new LlmError('bad_response', String((e as Error)?.message ?? e));
        if (err.code === 'budget_exhausted') {
          outcome = { status: 'budget_exhausted', symptom: 'budget_exhausted', error: err.message };
          break;
        }
        const fatal = err.code === 'auth' || err.code === 'cache_miss';
        consecutiveErrors++;
        if (
          (fatal || consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) &&
          opts.fallbackProvider &&
          !modelFallback
        ) {
          policy = new LlmPolicy(opts.fallbackProvider, opts.llm);
          modelFallback = true;
          consecutiveErrors = 0;
          continue;
        }
        if (fatal || consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
          outcome = { status: 'error', error: `${err.code}: ${err.message}` };
          break;
        }
        continue;
      }
      usage = addUsage(usage, decision.usage);

      if (decision.kind === 'invalid') {
        problem = decision.error;
        consecutiveErrors++;
        if (consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
          if (opts.fallbackProvider && !modelFallback) {
            policy = new LlmPolicy(opts.fallbackProvider, opts.llm);
            modelFallback = true;
            consecutiveErrors = 0;
            continue;
          }
          outcome = {
            status: 'error',
            error: `model gave ${MAX_CONSECUTIVE_ERRORS} bad replies in a row: ${decision.error}`,
          };
        }
        continue;
      }
      consecutiveErrors = 0;
      problem = undefined;
      const action = decision.action;
      const n = steps.length + 1;

      if (!isSrCommand(action)) {
        const step: AgentStep = {
          n,
          action,
          observation: { spoken: [] },
          ms: clock.now() - t0,
          usage: decision.usage,
        };
        steps.push(step);
        stepsUsed += 1;
        if (action.name === 'note') {
          memory.addNote(action.text);
        } else if (action.name === 'give_up') {
          outcome = { status: 'stuck', symptom: 'agent_gave_up' };
        } else {
          const res = await checkSuccess();
          outcome = res.ok
            ? { status: 'completed' }
            : { status: 'false_completion', symptom: 'false_completion' };
        }
        continue;
      }

      const obs = await session.perform(action);
      stepsUsed += stepCost(action);
      const step: AgentStep = {
        n,
        action,
        observation: obs,
        ms: clock.now() - t0,
        usage: decision.usage,
      };
      const key = session.cursorKey();
      if (key !== '') step.cursorKey = key;
      steps.push(step);
      lastObs = obs;
      memory.observe(obs);

      if (obs.event === 'not_testable') {
        outcome = { status: 'not_testable' };
        break;
      }
      if (obs.event === 'blocked_by_safety' && ++safetyBlocks >= MAX_SAFETY_BLOCKS) {
        outcome = { status: 'stuck', symptom: 'blocked_by_safety' };
        break;
      }
      const changes =
        action.name === 'activate' || action.name === 'press_key' || obs.event === 'page_loaded';
      if ((opts.autoSuccessCheck ?? true) && changes && (await checkSuccess()).ok) {
        outcome = { status: 'completed' };
        break;
      }
      const symptom = detector.observe(step);
      if (symptom) outcome = { status: 'stuck', symptom };
    }
  } catch (e) {
    outcome = { status: 'error', error: e instanceof Error ? e.message : String(e) };
  }

  const final = outcome ?? { status: 'error', error: 'loop ended without an outcome' };

  // Budget runs may still have reached the goal: the runner's check is the judge.
  if (final.status === 'budget_exhausted' || final.status === 'stuck') {
    try {
      if ((await checkSuccess()).ok) {
        final.status = 'completed';
        delete final.symptom;
      }
    } catch {
      // Keep the status we have.
    }
  }

  const findings = await buildFindings(opts, final, steps, detector);
  if (opts.closeSession ?? true) {
    try {
      await session.close();
    } catch {
      // Closing is best effort.
    }
  }

  const result: JourneyResult = {
    taskId: task.id,
    repeatIndex: opts.repeatIndex ?? 0,
    status: final.status,
    provider: primary.provider,
    model: primary.model,
    modelFallback,
    steps,
    findings,
    usage,
    success,
    startedAt: startedAt.toISOString(),
    finishedAt: new Date(clock.now()).toISOString(),
  };
  if (final.error !== undefined) result.error = final.error;
  return JourneyResultSchema.parse(result);
}

async function buildFindings(
  opts: RunJourneyOptions,
  outcome: Outcome,
  steps: AgentStep[],
  detector: StuckDetector,
): Promise<Finding[]> {
  const symptom = outcome.symptom;
  if (symptom === undefined || outcome.status === 'completed') return [];
  const stuckStep = Math.max(0, detector.stuckStep() || steps.at(-1)?.n || 0);
  if (opts.diagnoser) {
    try {
      const found = await opts.diagnoser.diagnose({ task: opts.task, symptom, steps, stuckStep });
      if (found.length > 0) return found.map(normaliseFinding);
    } catch {
      // Fall back to the symptom guess below.
    }
  }
  const guess = findingFromSymptom(symptom, steps, stuckStep);
  return guess ? [guess] : [];
}

/** Run with the rule-based `BaselineAgent` (no LLM, 0 requests). */
export function runBaselineJourney(
  opts: Omit<RunJourneyOptions, 'provider' | 'policy'>,
): Promise<JourneyResult> {
  return runJourney({ ...opts, policy: new BaselineAgent() });
}
