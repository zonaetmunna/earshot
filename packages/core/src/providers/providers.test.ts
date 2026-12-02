import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { LlmChatRequest, LlmChatResponse } from '../types.ts';
import { buildToolDefs } from '../agent/tools.ts';
import { cacheKey, FileResponseCache, MemoryResponseCache } from './cache.ts';
import { CachedProvider, ReplayProvider } from './cached-provider.ts';
import { FakeClock } from './clock.ts';
import { LlmError, parseRetryAfter } from './errors.ts';
import { createProvider } from './factory.ts';
import { GeminiProvider, toGeminiSchema } from './gemini.ts';
import type { FetchLike } from './http.ts';
import { LedgerProvider, UsageLedger } from './ledger.ts';
import { OpenAiCompatibleProvider, toolCallFromText } from './openai-compatible.ts';
import { RateLimitedProvider, RateLimiter, withBackoff } from './rate-limit.ts';
import { ScriptedProvider } from './scripted.ts';

const req: LlmChatRequest = {
  messages: [
    { role: 'system', content: 'sys' },
    { role: 'user', content: 'hello' },
  ],
  tools: buildToolDefs().slice(0, 3),
  toolChoice: 'required',
  maxOutputTokens: 100,
  temperature: 0,
};

interface Captured {
  url: string;
  init: RequestInit;
  body: Record<string, unknown>;
}

function fakeFetch(
  replies: { status?: number; body: unknown; headers?: Record<string, string> }[],
): { fetch: FetchLike; calls: Captured[] } {
  const calls: Captured[] = [];
  let i = 0;
  const f: FetchLike = (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body as string) as Record<string, unknown> });
    const r = replies[Math.min(i++, replies.length - 1)];
    if (!r) return Promise.reject(new Error('no reply'));
    return Promise.resolve(
      new Response(typeof r.body === 'string' ? r.body : JSON.stringify(r.body), {
        status: r.status ?? 200,
        headers: r.headers ?? {},
      }),
    );
  };
  return { fetch: f, calls };
}

const openAiReply = {
  model: 'qwen3:4b-instruct',
  choices: [
    {
      finish_reason: 'tool_calls',
      message: {
        role: 'assistant',
        content: '',
        tool_calls: [
          {
            id: 'c1',
            type: 'function',
            function: { name: 'next_heading', arguments: '{"level":2}' },
          },
        ],
      },
    },
  ],
  usage: { prompt_tokens: 120, completion_tokens: 9 },
};

describe('OpenAiCompatibleProvider', () => {
  it('sends tools in OpenAI format and parses tool calls and usage', async () => {
    const { fetch, calls } = fakeFetch([{ body: openAiReply }]);
    const p = new OpenAiCompatibleProvider({
      kind: 'groq',
      model: 'llama',
      baseUrl: 'https://api.example/v1/',
      apiKey: 'k-123',
      fetch,
    });
    const res = await p.chat(req);
    expect(calls[0]?.url).toBe('https://api.example/v1/chat/completions');
    expect((calls[0]?.init.headers as Record<string, string>).authorization).toBe('Bearer k-123');
    expect(calls[0]?.body.tool_choice).toBe('required');
    expect(calls[0]?.body.max_tokens).toBe(100);
    expect((calls[0]?.body.tools as unknown[])[0]).toMatchObject({
      type: 'function',
      function: { name: 'read_next' },
    });
    expect(res.toolCalls).toEqual([{ id: 'c1', name: 'next_heading', arguments: { level: 2 } }]);
    expect(res.usage).toEqual({
      requests: 1,
      inputTokens: 120,
      outputTokens: 9,
      cachedRequests: 0,
    });
    expect(res.finishReason).toBe('tool_calls');
  });

  it('maps 429 to rate_limited with Retry-After, and 401 to auth', async () => {
    const p429 = new OpenAiCompatibleProvider({
      kind: 'groq',
      model: 'm',
      baseUrl: 'http://x',
      fetch: fakeFetch([{ status: 429, body: 'slow down', headers: { 'retry-after': '7' } }]).fetch,
    });
    await expect(p429.chat(req)).rejects.toMatchObject({
      code: 'rate_limited',
      retryAfterMs: 7000,
    });
    const p401 = new OpenAiCompatibleProvider({
      kind: 'groq',
      model: 'm',
      baseUrl: 'http://x',
      fetch: fakeFetch([{ status: 401, body: 'no' }]).fetch,
    });
    await expect(p401.chat(req)).rejects.toMatchObject({ code: 'auth' });
  });

  it('maps a fetch failure to network and bad JSON to bad_response', async () => {
    const p = new OpenAiCompatibleProvider({
      kind: 'ollama',
      model: 'm',
      baseUrl: 'http://x',
      fetch: () => Promise.reject(new Error('ECONNREFUSED')),
    });
    await expect(p.chat(req)).rejects.toMatchObject({ code: 'network' });
    await expect(p.chat(req)).rejects.toThrow(/http:\/\/x failed: ECONNREFUSED.*ollama serve/);
    const q = new OpenAiCompatibleProvider({
      kind: 'ollama',
      model: 'm',
      baseUrl: 'http://x',
      fetch: fakeFetch([{ body: '<html>' }]).fetch,
    });
    await expect(q.chat(req)).rejects.toMatchObject({ code: 'bad_response' });
  });

  it('reads a tool call written as text by a small model', async () => {
    const reply = {
      choices: [{ message: { content: 'Sure: {"name": "read_next", "arguments": {}}' } }],
    };
    const p = new OpenAiCompatibleProvider({
      kind: 'ollama',
      model: 'm',
      baseUrl: 'http://x',
      fetch: fakeFetch([{ body: reply }]).fetch,
    });
    const res = await p.chat(req);
    expect(res.toolCalls[0]?.name).toBe('read_next');
    expect(res.usage.inputTokens).toBeGreaterThan(0); // estimated
    expect(toolCallFromText('{"name":"rm_rf"}', ['read_next'])).toBeUndefined();
  });

  it('keeps bad argument JSON visible for validation', async () => {
    const reply = structuredClone(openAiReply);
    reply.choices[0]!.message.tool_calls[0]!.function.arguments = '{level:';
    const p = new OpenAiCompatibleProvider({
      kind: 'ollama',
      model: 'm',
      baseUrl: 'http://x',
      fetch: fakeFetch([{ body: reply }]).fetch,
    });
    expect((await p.chat(req)).toolCalls[0]?.arguments).toEqual({ _invalidJson: '{level:' });
  });
});

describe('GeminiProvider', () => {
  it('sends systemInstruction and functionDeclarations, key in a header', async () => {
    const { fetch, calls } = fakeFetch([
      {
        body: {
          candidates: [
            {
              content: { parts: [{ functionCall: { name: 'read_next', args: {} } }] },
              finishReason: 'STOP',
            },
          ],
          usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 4 },
        },
      },
    ]);
    const p = new GeminiProvider({ model: 'gemini-flash', apiKey: 'g-key', fetch });
    const res = await p.chat(req);
    const c = calls[0]!;
    expect(c.url).toContain('/models/gemini-flash:generateContent');
    expect(c.url).not.toContain('g-key');
    expect((c.init.headers as Record<string, string>)['x-goog-api-key']).toBe('g-key');
    expect(c.body.systemInstruction).toEqual({ parts: [{ text: 'sys' }] });
    expect(c.body.toolConfig).toEqual({ functionCallingConfig: { mode: 'ANY' } });
    expect(JSON.stringify(c.body.tools)).not.toContain('additionalProperties');
    expect(res.toolCalls[0]).toMatchObject({ name: 'read_next', arguments: {} });
    expect(res.usage).toMatchObject({ requests: 1, inputTokens: 50, outputTokens: 4 });
  });

  it('strips JSON Schema keys Gemini does not accept', () => {
    expect(
      toGeminiSchema({
        type: 'object',
        additionalProperties: false,
        properties: { a: { type: 'string', $schema: 'x', enum: ['x'] } },
      }),
    ).toEqual({ type: 'object', properties: { a: { type: 'string', enum: ['x'] } } });
  });
});

describe('cache', () => {
  const dirs: string[] = [];
  afterEach(async () => {
    for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true });
  });

  it('gives the same key for the same request and model only', () => {
    const reordered = {
      temperature: 0,
      maxOutputTokens: 100,
      toolChoice: 'required' as const,
      tools: req.tools,
      messages: req.messages,
    };
    expect(cacheKey('m', req)).toBe(cacheKey('m', reordered));
    expect(cacheKey('m', req)).not.toBe(cacheKey('m2', req));
    expect(cacheKey('m', req)).not.toBe(cacheKey('m', { ...req, temperature: 1 }));
  });

  it('records on disk, then replays with zero requests', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'earshot-cache-'));
    dirs.push(dir);
    const cache = new FileResponseCache(dir);
    const live = new ScriptedProvider([{ name: 'read_next' }], 'm');
    const recorded = await new CachedProvider(live, cache).chat(req);
    expect(recorded.fromCache).toBe(false);
    expect(await readdir(dir)).toHaveLength(1);

    const replayed = await new ReplayProvider('m', new FileResponseCache(dir)).chat(req);
    expect(replayed.fromCache).toBe(true);
    expect(replayed.usage).toEqual({
      requests: 0,
      inputTokens: 0,
      outputTokens: 0,
      cachedRequests: 1,
    });
    expect(replayed.toolCalls).toEqual(recorded.toolCalls);
  });

  it('replay fails with cache_miss and never calls a provider', async () => {
    await expect(
      new ReplayProvider('m', new MemoryResponseCache()).chat(req),
    ).rejects.toMatchObject({
      code: 'cache_miss',
    });
  });

  it('refresh mode always asks the provider', async () => {
    const cache = new MemoryResponseCache();
    const live = new ScriptedProvider(() => ({ name: 'read_next' }), 'm');
    await new CachedProvider(live, cache).chat(req);
    await new CachedProvider(live, cache, 'refresh').chat(req);
    await new CachedProvider(live, cache).chat(req);
    expect(live.calls).toBe(2);
  });
});

describe('rate limits', () => {
  it('waits when the rpm window is full', async () => {
    const clock = new FakeClock(0);
    const lim = new RateLimiter(2, clock);
    await lim.acquire();
    await lim.acquire();
    expect(clock.sleeps).toEqual([]);
    await lim.acquire();
    expect(clock.sleeps).toHaveLength(1);
    expect(clock.now()).toBeGreaterThanOrEqual(60_000);
  });

  it('backs off on 429 using Retry-After, then succeeds', async () => {
    const clock = new FakeClock(0);
    let n = 0;
    const out = await withBackoff(
      () => {
        n++;
        if (n < 3)
          return Promise.reject(
            new LlmError('rate_limited', '429', n === 1 ? { retryAfterMs: 5000 } : {}),
          );
        return Promise.resolve('ok');
      },
      { clock, baseDelayMs: 1000 },
    );
    expect(out).toBe('ok');
    expect(clock.sleeps).toEqual([5000, 2000]);
  });

  it('gives up after maxRetries and does not retry auth errors', async () => {
    const clock = new FakeClock(0);
    await expect(
      withBackoff(() => Promise.reject(new LlmError('rate_limited', '429')), {
        clock,
        maxRetries: 2,
      }),
    ).rejects.toMatchObject({ code: 'rate_limited' });
    expect(clock.sleeps).toHaveLength(2);
    let calls = 0;
    await expect(
      withBackoff(
        () => {
          calls++;
          return Promise.reject(new LlmError('auth', 'bad key'));
        },
        { clock },
      ),
    ).rejects.toMatchObject({ code: 'auth' });
    expect(calls).toBe(1);
  });

  it('RateLimitedProvider retries a 429 from the server', async () => {
    const clock = new FakeClock(0);
    const { fetch } = fakeFetch([
      { status: 429, body: 'x', headers: { 'retry-after': '1' } },
      { body: openAiReply },
    ]);
    const inner = new OpenAiCompatibleProvider({
      kind: 'groq',
      model: 'm',
      baseUrl: 'http://x',
      fetch,
    });
    const p = new RateLimitedProvider(inner, { rpm: 30, clock });
    expect((await p.chat(req)).toolCalls).toHaveLength(1);
    expect(clock.sleeps).toEqual([1000]);
  });

  it('parses Retry-After dates', () => {
    expect(parseRetryAfter('Thu, 01 Jan 1970 00:00:10 GMT', 0)).toBe(10_000);
    expect(parseRetryAfter(null)).toBeUndefined();
  });
});

describe('UsageLedger', () => {
  it('counts per provider and day, enforces daily limits, saves and loads', async () => {
    const clock = new FakeClock(Date.parse('2026-12-02T10:00:00Z'));
    const ledger = new UsageLedger(clock);
    const p = new LedgerProvider(new ScriptedProvider(() => ({ name: 'read_next' }), 'm'), ledger, {
      requests: 2,
    });
    await p.chat(req);
    await p.chat(req);
    await expect(p.chat(req)).rejects.toMatchObject({ code: 'budget_exhausted' });
    expect(ledger.today('fake', 'm').requests).toBe(2);

    clock.advance(24 * 3600_000);
    await p.chat(req); // a new day resets the daily count
    expect(ledger.total().requests).toBe(3);

    const dir = await mkdtemp(join(tmpdir(), 'earshot-ledger-'));
    try {
      const path = join(dir, 'ledger.json');
      await ledger.save(path);
      const loaded = await UsageLedger.load(path, clock);
      expect(loaded.byProvider()['fake/m']?.requests).toBe(3);
      expect((await UsageLedger.load(join(dir, 'missing.json'))).total().requests).toBe(0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('createProvider', () => {
  it('asks for a key by env var name when it is missing', () => {
    expect(() =>
      createProvider({ kind: 'groq', model: 'llama' }, { env: {}, cache: false }),
    ).toThrow(/GROQ_API_KEY/);
    expect(() => createProvider({ kind: 'gemini', model: 'g' }, { env: {}, cache: false })).toThrow(
      /GEMINI_API_KEY/,
    );
  });

  it('builds Ollama with /v1 and no key, wrapped in the cache', async () => {
    const { fetch, calls } = fakeFetch([{ body: openAiReply }]);
    const cache = new MemoryResponseCache();
    const p = createProvider(
      { kind: 'ollama', model: 'qwen3:4b-instruct' },
      { env: { OLLAMA_BASE_URL: 'http://localhost:11434' }, fetch, cache },
    );
    expect(p.kind).toBe('ollama');
    await p.chat(req);
    const again = await p.chat(req);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('http://localhost:11434/v1/chat/completions');
    expect(again.fromCache).toBe(true);
    expect(cache.size).toBe(1);
  });

  it('uses the key from a custom env var for GitHub Models', async () => {
    const { fetch, calls } = fakeFetch([{ body: openAiReply }]);
    const p = createProvider(
      { kind: 'github-models', model: 'openai/gpt-4.1-mini', apiKeyEnv: 'MY_TOKEN' },
      { env: { MY_TOKEN: 'gh-1' }, fetch, cache: false },
    );
    await p.chat(req);
    expect(calls[0]?.url).toBe('https://models.github.ai/inference/chat/completions');
    expect((calls[0]?.init.headers as Record<string, string>).authorization).toBe('Bearer gh-1');
  });

  it('needs a script for fake and a cache for replay', async () => {
    expect(() => createProvider({ kind: 'fake', model: 'f' })).toThrow(/script/);
    expect(() => createProvider({ kind: 'replay', model: 'r' }, { cache: false })).toThrow(/cache/);
    const fake = createProvider(
      { kind: 'fake', model: 'f' },
      { script: [{ name: 'done', summary: 'x' }] },
    );
    const res: LlmChatResponse = await fake.chat(req);
    expect(res.toolCalls[0]).toMatchObject({ name: 'done', arguments: { summary: 'x' } });
  });

  it('needs a base URL for openai-compatible', () => {
    expect(() =>
      createProvider({ kind: 'openai-compatible', model: 'm' }, { env: {}, cache: false }),
    ).toThrow(/base URL/);
  });
});
