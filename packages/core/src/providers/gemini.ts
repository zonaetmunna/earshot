import type {
  JsonSchema,
  LlmChatRequest,
  LlmChatResponse,
  LlmMessage,
  LlmProvider,
  LlmToolCall,
} from '../types.ts';
import { LlmError } from './errors.ts';
import { isRecord, postJson, type FetchLike } from './http.ts';
import { estimateRequestTokens, estimateTokens } from './tokens.ts';

export const GEMINI_DEFAULT_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';

export interface GeminiOptions {
  model: string;
  apiKey: string;
  baseUrl?: string;
  fetch?: FetchLike;
  timeoutMs?: number;
}

type GeminiPart =
  | { text: string }
  | { functionCall: { name: string; args: Record<string, unknown>; id?: string } }
  | { functionResponse: { name: string; response: Record<string, unknown>; id?: string } };

interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

/** JSON Schema keys Gemini accepts (an OpenAPI subset). Others are dropped. */
const GEMINI_SCHEMA_KEYS = new Set([
  'type',
  'description',
  'properties',
  'required',
  'enum',
  'items',
  'minimum',
  'maximum',
  'format',
  'nullable',
]);

export function toGeminiSchema(schema: JsonSchema): JsonSchema {
  const out: JsonSchema = {};
  for (const [k, v] of Object.entries(schema)) {
    if (!GEMINI_SCHEMA_KEYS.has(k)) continue;
    if (k === 'properties' && isRecord(v)) {
      out[k] = Object.fromEntries(
        Object.entries(v).map(([pk, pv]) => [pk, isRecord(pv) ? toGeminiSchema(pv) : pv]),
      );
    } else if (k === 'items' && isRecord(v)) {
      out[k] = toGeminiSchema(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

/** Convert our messages. System text goes to `systemInstruction`. */
export function toGeminiContents(messages: readonly LlmMessage[]): {
  system: string | undefined;
  contents: GeminiContent[];
} {
  const systemParts: string[] = [];
  const contents: GeminiContent[] = [];
  const toolNames = new Map<string, string>();
  for (const m of messages) {
    switch (m.role) {
      case 'system':
        systemParts.push(m.content);
        break;
      case 'user':
        contents.push({ role: 'user', parts: [{ text: m.content }] });
        break;
      case 'assistant': {
        const parts: GeminiPart[] = [];
        if (m.content !== '') parts.push({ text: m.content });
        for (const c of m.toolCalls ?? []) {
          toolNames.set(c.id, c.name);
          parts.push({ functionCall: { name: c.name, args: c.arguments } });
        }
        if (parts.length > 0) contents.push({ role: 'model', parts });
        break;
      }
      case 'tool':
        contents.push({
          role: 'user',
          parts: [
            {
              functionResponse: {
                name: toolNames.get(m.toolCallId) ?? 'tool',
                response: { content: m.content },
              },
            },
          ],
        });
        break;
    }
  }
  return { system: systemParts.length > 0 ? systemParts.join('\n\n') : undefined, contents };
}

/** Google AI Studio (Gemini) REST client, free tier. Plain `fetch`, key in a header. */
export class GeminiProvider implements LlmProvider {
  readonly kind = 'gemini' as const;
  readonly model: string;
  private readonly opts: GeminiOptions;

  constructor(opts: GeminiOptions) {
    this.opts = opts;
    this.model = opts.model;
  }

  async chat(req: LlmChatRequest, callOpts?: { signal?: AbortSignal }): Promise<LlmChatResponse> {
    const { system, contents } = toGeminiContents(req.messages);
    const body: Record<string, unknown> = { contents };
    if (system !== undefined) body.systemInstruction = { parts: [{ text: system }] };
    if (req.tools.length > 0) {
      body.tools = [
        {
          functionDeclarations: req.tools.map((t) => ({
            name: t.name,
            description: t.description,
            parameters: toGeminiSchema(t.parameters),
          })),
        },
      ];
      body.toolConfig = {
        functionCallingConfig: { mode: req.toolChoice === 'required' ? 'ANY' : 'AUTO' },
      };
    }
    const gen: Record<string, number> = {};
    if (req.temperature !== undefined) gen.temperature = req.temperature;
    if (req.maxOutputTokens !== undefined) gen.maxOutputTokens = req.maxOutputTokens;
    if (Object.keys(gen).length > 0) body.generationConfig = gen;

    const base = (this.opts.baseUrl ?? GEMINI_DEFAULT_BASE_URL).replace(/\/+$/, '');
    const url = `${base}/models/${encodeURIComponent(this.model)}:generateContent`;
    const json = await postJson('gemini', url, { 'x-goog-api-key': this.opts.apiKey }, body, {
      fetch: this.opts.fetch ?? fetch,
      timeoutMs: this.opts.timeoutMs ?? 120_000,
      ...(callOpts?.signal ? { signal: callOpts.signal } : {}),
    });
    return this.parse(json, req);
  }

  private parse(json: unknown, req: LlmChatRequest): LlmChatResponse {
    if (!isRecord(json) || !Array.isArray(json.candidates) || json.candidates.length === 0) {
      const blocked =
        isRecord(json) && isRecord(json.promptFeedback)
          ? json.promptFeedback.blockReason
          : undefined;
      throw new LlmError(
        'bad_response',
        `gemini: reply has no candidates${typeof blocked === 'string' ? ` (blocked: ${blocked})` : ''}`,
      );
    }
    const cand: unknown = json.candidates[0];
    const parts =
      isRecord(cand) && isRecord(cand.content) && Array.isArray(cand.content.parts)
        ? (cand.content.parts as unknown[])
        : [];
    const toolCalls: LlmToolCall[] = [];
    const texts: string[] = [];
    parts.forEach((p, i) => {
      if (!isRecord(p)) return;
      if (typeof p.text === 'string') texts.push(p.text);
      const fc = p.functionCall;
      if (isRecord(fc) && typeof fc.name === 'string') {
        toolCalls.push({
          id: typeof fc.id === 'string' ? fc.id : `call_${i}`,
          name: fc.name,
          arguments: isRecord(fc.args) ? fc.args : {},
        });
      }
    });
    const text = texts.join('');
    const meta = isRecord(json.usageMetadata) ? json.usageMetadata : {};
    const inputTokens =
      typeof meta.promptTokenCount === 'number'
        ? meta.promptTokenCount
        : estimateRequestTokens(req);
    const outputTokens =
      typeof meta.candidatesTokenCount === 'number'
        ? meta.candidatesTokenCount
        : estimateTokens(text + JSON.stringify(toolCalls));
    const finish = isRecord(cand) ? cand.finishReason : undefined;
    const res: LlmChatResponse = {
      model: typeof json.modelVersion === 'string' ? json.modelVersion : this.model,
      toolCalls,
      usage: { requests: 1, inputTokens, outputTokens, cachedRequests: 0 },
      fromCache: false,
      finishReason:
        toolCalls.length > 0 ? 'tool_calls' : finish === 'MAX_TOKENS' ? 'length' : 'stop',
    };
    if (text !== '') res.text = text;
    return res;
  }
}
