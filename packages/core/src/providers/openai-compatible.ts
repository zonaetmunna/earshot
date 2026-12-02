import type {
  LlmChatRequest,
  LlmChatResponse,
  LlmMessage,
  LlmProvider,
  LlmToolCall,
  ProviderKind,
} from '../types.ts';
import { LlmError } from './errors.ts';
import { isRecord, postJson, type FetchLike } from './http.ts';
import { estimateRequestTokens, estimateTokens } from './tokens.ts';

export interface OpenAiCompatibleOptions {
  kind: ProviderKind;
  model: string;
  /** For example `http://localhost:11434/v1` (Ollama) or `https://api.groq.com/openai/v1`. */
  baseUrl: string;
  /** The key itself (read from env by the factory). Optional for Ollama. */
  apiKey?: string;
  extraHeaders?: Record<string, string>;
  fetch?: FetchLike;
  timeoutMs?: number;
}

type OpenAiMessage =
  | { role: 'system' | 'user'; content: string }
  | {
      role: 'assistant';
      content: string;
      tool_calls?: {
        id: string;
        type: 'function';
        function: { name: string; arguments: string };
      }[];
    }
  | { role: 'tool'; tool_call_id: string; content: string };

export function toOpenAiMessages(messages: readonly LlmMessage[]): OpenAiMessage[] {
  return messages.map((m): OpenAiMessage => {
    switch (m.role) {
      case 'system':
      case 'user':
        return { role: m.role, content: m.content };
      case 'assistant':
        return m.toolCalls && m.toolCalls.length > 0
          ? {
              role: 'assistant',
              content: m.content,
              tool_calls: m.toolCalls.map((c) => ({
                id: c.id,
                type: 'function',
                function: { name: c.name, arguments: JSON.stringify(c.arguments) },
              })),
            }
          : { role: 'assistant', content: m.content };
      case 'tool':
        return { role: 'tool', tool_call_id: m.toolCallId, content: m.content };
    }
  });
}

/** Parse the JSON `arguments` string. Bad JSON becomes `{ _invalidJson }`, which fails validation later. */
export function parseArguments(raw: unknown): Record<string, unknown> {
  if (isRecord(raw)) return raw;
  if (typeof raw !== 'string' || raw.trim() === '') return {};
  try {
    const v: unknown = JSON.parse(raw);
    return isRecord(v) ? v : { _invalidJson: raw };
  } catch {
    return { _invalidJson: raw };
  }
}

/**
 * Small local models sometimes write the tool call as JSON text instead of a real tool call.
 * Accept `{"name": "...", "arguments": {...}}` in the text as a fallback.
 */
export function toolCallFromText(
  text: string,
  toolNames: readonly string[],
): LlmToolCall | undefined {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return undefined;
  try {
    const v: unknown = JSON.parse(text.slice(start, end + 1));
    if (!isRecord(v) || typeof v.name !== 'string' || !toolNames.includes(v.name)) return undefined;
    const args = v.arguments ?? v.parameters ?? {};
    return { id: 'text_call_0', name: v.name, arguments: parseArguments(args) };
  } catch {
    return undefined;
  }
}

function mapFinish(reason: unknown): LlmChatResponse['finishReason'] {
  if (reason === 'tool_calls' || reason === 'function_call') return 'tool_calls';
  if (reason === 'length') return 'length';
  return 'stop';
}

/**
 * One client for every OpenAI-compatible chat API: Ollama (`/v1`), Groq, GitHub Models,
 * OpenRouter, LM Studio, llama.cpp server. Plain `fetch`, no SDK.
 */
export class OpenAiCompatibleProvider implements LlmProvider {
  readonly kind: ProviderKind;
  readonly model: string;
  private readonly opts: OpenAiCompatibleOptions;

  constructor(opts: OpenAiCompatibleOptions) {
    this.kind = opts.kind;
    this.model = opts.model;
    this.opts = opts;
  }

  async chat(req: LlmChatRequest, callOpts?: { signal?: AbortSignal }): Promise<LlmChatResponse> {
    const body: Record<string, unknown> = {
      model: this.model,
      messages: toOpenAiMessages(req.messages),
      stream: false,
    };
    if (req.tools.length > 0) {
      body.tools = req.tools.map((t) => ({
        type: 'function',
        function: { name: t.name, description: t.description, parameters: t.parameters },
      }));
      body.tool_choice = req.toolChoice ?? 'auto';
    }
    if (req.maxOutputTokens !== undefined) body.max_tokens = req.maxOutputTokens;
    if (req.temperature !== undefined) body.temperature = req.temperature;

    const headers: Record<string, string> = { ...this.opts.extraHeaders };
    if (this.opts.apiKey) headers.authorization = `Bearer ${this.opts.apiKey}`;
    const url = `${this.opts.baseUrl.replace(/\/+$/, '')}/chat/completions`;
    const json = await postJson(this.kind, url, headers, body, {
      fetch: this.opts.fetch ?? fetch,
      timeoutMs: this.opts.timeoutMs ?? 120_000,
      ...(callOpts?.signal ? { signal: callOpts.signal } : {}),
    });
    return this.parse(json, req);
  }

  private parse(json: unknown, req: LlmChatRequest): LlmChatResponse {
    if (!isRecord(json) || !Array.isArray(json.choices) || json.choices.length === 0) {
      throw new LlmError('bad_response', `${this.kind}: reply has no choices`);
    }
    const choice: unknown = json.choices[0];
    const message = isRecord(choice) && isRecord(choice.message) ? choice.message : undefined;
    if (!message) throw new LlmError('bad_response', `${this.kind}: reply has no message`);

    const text = typeof message.content === 'string' ? message.content : '';
    const toolCalls: LlmToolCall[] = [];
    if (Array.isArray(message.tool_calls)) {
      message.tool_calls.forEach((c: unknown, i) => {
        if (!isRecord(c) || !isRecord(c.function) || typeof c.function.name !== 'string') return;
        toolCalls.push({
          id: typeof c.id === 'string' && c.id !== '' ? c.id : `call_${i}`,
          name: c.function.name,
          arguments: parseArguments(c.function.arguments),
        });
      });
    }
    if (toolCalls.length === 0 && text !== '') {
      const fromText = toolCallFromText(
        text,
        req.tools.map((t) => t.name),
      );
      if (fromText) toolCalls.push(fromText);
    }

    const usage = isRecord(json.usage) ? json.usage : {};
    const inputTokens =
      typeof usage.prompt_tokens === 'number' ? usage.prompt_tokens : estimateRequestTokens(req);
    const outputTokens =
      typeof usage.completion_tokens === 'number'
        ? usage.completion_tokens
        : estimateTokens(text + JSON.stringify(toolCalls));

    const res: LlmChatResponse = {
      model: typeof json.model === 'string' ? json.model : this.model,
      toolCalls,
      usage: { requests: 1, inputTokens, outputTokens, cachedRequests: 0 },
      fromCache: false,
      finishReason:
        toolCalls.length > 0
          ? 'tool_calls'
          : mapFinish(isRecord(choice) ? choice.finish_reason : undefined),
    };
    if (text !== '') res.text = text;
    return res;
  }
}
