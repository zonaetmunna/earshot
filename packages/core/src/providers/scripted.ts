import type {
  AgentAction,
  LlmChatRequest,
  LlmChatResponse,
  LlmProvider,
  LlmToolCall,
} from '../types.ts';
import { estimateRequestTokens, estimateTokens } from './tokens.ts';

/** One scripted answer: an action, a raw tool call, plain text, or an error to throw. */
export type ScriptStep =
  | AgentAction
  | { toolCall: { name: string; arguments: Record<string, unknown> } }
  | { text: string }
  | { error: Error };

export type ScriptFn = (req: LlmChatRequest, index: number) => ScriptStep;

/**
 * Deterministic fake provider (kind `fake`) for tests. No network, no randomness.
 * It keeps every request, so tests can check what the model would have seen.
 */
export class ScriptedProvider implements LlmProvider {
  readonly kind = 'fake' as const;
  readonly requests: LlmChatRequest[] = [];
  readonly model: string;
  private index = 0;
  private readonly script: readonly ScriptStep[] | ScriptFn;
  private readonly whenEmpty: ScriptStep;

  /** `whenEmpty`: what to answer when a list script runs out. Default: `give_up`. */
  constructor(
    script: readonly ScriptStep[] | ScriptFn,
    model = 'scripted',
    whenEmpty: ScriptStep = { name: 'give_up', reason: 'script ended', where: 'unknown' },
  ) {
    this.script = script;
    this.model = model;
    this.whenEmpty = whenEmpty;
  }

  chat(req: LlmChatRequest): Promise<LlmChatResponse> {
    this.requests.push(structuredClone(req));
    const i = this.index++;
    const step =
      typeof this.script === 'function' ? this.script(req, i) : (this.script[i] ?? this.whenEmpty);
    if ('error' in step) return Promise.reject(step.error);

    const toolCalls: LlmToolCall[] = [];
    let text: string | undefined;
    if ('text' in step && !('name' in step)) {
      text = step.text;
    } else if ('toolCall' in step) {
      toolCalls.push({ id: `fake_${i}`, ...step.toolCall });
    } else {
      const { name, ...args } = step;
      toolCalls.push({ id: `fake_${i}`, name, arguments: args });
    }
    const res: LlmChatResponse = {
      model: this.model,
      toolCalls,
      usage: {
        requests: 1,
        inputTokens: estimateRequestTokens(req),
        outputTokens: estimateTokens(JSON.stringify(toolCalls) + (text ?? '')),
        cachedRequests: 0,
      },
      fromCache: false,
      finishReason: toolCalls.length > 0 ? 'tool_calls' : 'stop',
    };
    if (text !== undefined) res.text = text;
    return Promise.resolve(res);
  }

  /** How many answers were given. */
  get calls(): number {
    return this.index;
  }
}
