import type { StuckConfig } from './stuck.ts';
import type { AgentAction, AgentStep, LlmProvider, LlmUsage, SrObservation } from '../types.ts';
import type { AgentMemory } from './memory.ts';
import { parseToolCall } from './parse-action.ts';
import { buildMessages } from './prompt.ts';
import { buildToolDefs } from './tools.ts';

/**
 * What a policy may know. Only the goal, placeholder NAMES, and spoken text.
 * No test-data values, no cursor keys, no page.
 */
export interface PolicyContext {
  goal: string;
  placeholders: readonly string[];
  startObservation: SrObservation;
  /** Steps so far. `cursorKey` is removed before they reach a policy. */
  steps: readonly AgentStep[];
  lastObservation: SrObservation;
  memory: AgentMemory;
  stepsUsed: number;
  maxSteps: number;
  /** A problem with the last reply, to show the model once. */
  problem?: string;
}

export type Decision =
  | { kind: 'action'; action: AgentAction; usage: LlmUsage }
  | { kind: 'invalid'; error: string; usage: LlmUsage };

/** Chooses the next action. The LLM policy and the rule-based baseline both implement this. */
export interface AgentPolicy {
  readonly provider: LlmProvider['kind'];
  readonly model: string;
  /** Stuck-detector settings this policy needs. `RunJourneyOptions.stuck` wins over these. */
  readonly stuckConfig?: Partial<StuckConfig>;
  decide(ctx: PolicyContext, signal?: AbortSignal): Promise<Decision>;
}

export interface LlmPolicyOptions {
  /** Recent steps shown in full. Default 15 (short prompts for free tiers). */
  windowSize?: number;
  /** Default 300. */
  maxOutputTokens?: number;
  /** Default 0. */
  temperature?: number;
}

/** Asks an LLM for one tool call per turn. */
export class LlmPolicy implements AgentPolicy {
  readonly provider: LlmProvider['kind'];
  readonly model: string;
  private readonly llm: LlmProvider;
  private readonly opts: Required<LlmPolicyOptions>;
  private readonly tools = buildToolDefs();

  constructor(llm: LlmProvider, opts: LlmPolicyOptions = {}) {
    this.llm = llm;
    this.provider = llm.kind;
    this.model = llm.model;
    this.opts = { windowSize: 15, maxOutputTokens: 300, temperature: 0, ...opts };
  }

  async decide(ctx: PolicyContext, signal?: AbortSignal): Promise<Decision> {
    // Values are not in the context, so the prompt builder masks nothing here.
    const testData = Object.fromEntries(ctx.placeholders.map((p) => [p, '']));
    const messages = buildMessages({
      goal: ctx.goal,
      testData,
      memory: ctx.memory,
      startObservation: ctx.startObservation,
      steps: ctx.steps,
      stepsUsed: ctx.stepsUsed,
      maxSteps: ctx.maxSteps,
      windowSize: this.opts.windowSize,
      ...(ctx.problem !== undefined ? { problem: ctx.problem } : {}),
    });
    const res = await this.llm.chat(
      {
        messages,
        tools: this.tools,
        toolChoice: 'required',
        maxOutputTokens: this.opts.maxOutputTokens,
        temperature: this.opts.temperature,
      },
      signal ? { signal } : undefined,
    );
    const call = res.toolCalls[0];
    if (!call) {
      return {
        kind: 'invalid',
        error: 'You did not call a tool. Call exactly one tool.',
        usage: res.usage,
      };
    }
    const parsed = parseToolCall(call, ctx.placeholders);
    return parsed.ok
      ? { kind: 'action', action: parsed.action, usage: res.usage }
      : { kind: 'invalid', error: parsed.error, usage: res.usage };
  }
}
