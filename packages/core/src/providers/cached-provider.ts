import type {
  LlmChatRequest,
  LlmChatResponse,
  LlmProvider,
  ProviderKind,
  ResponseCache,
} from '../types.ts';
import { LlmError } from './errors.ts';

/**
 * - `record`: answer from the cache when we can, else ask the provider and save the answer.
 * - `replay`: answer ONLY from the cache. A miss is a `cache_miss` error (no network).
 * - `refresh`: always ask the provider and overwrite the cache.
 */
export type CacheMode = 'record' | 'replay' | 'refresh';

/** A cached answer costs nothing: 0 requests, 0 tokens, 1 cached request. */
function asCached(res: LlmChatResponse): LlmChatResponse {
  return {
    ...res,
    fromCache: true,
    usage: { requests: 0, inputTokens: 0, outputTokens: 0, cachedRequests: 1 },
  };
}

/** Wraps a provider with a response cache. */
export class CachedProvider implements LlmProvider {
  readonly kind: ProviderKind;
  readonly model: string;
  private readonly inner: LlmProvider;
  private readonly cache: ResponseCache;
  private readonly mode: CacheMode;

  constructor(inner: LlmProvider, cache: ResponseCache, mode: CacheMode = 'record') {
    this.inner = inner;
    this.cache = cache;
    this.mode = mode;
    this.kind = inner.kind;
    this.model = inner.model;
  }

  async chat(req: LlmChatRequest, opts?: { signal?: AbortSignal }): Promise<LlmChatResponse> {
    const key = this.cache.key(this.model, req);
    if (this.mode !== 'refresh') {
      const hit = await this.cache.get(key);
      if (hit) return asCached(hit);
    }
    const res = await this.inner.chat(req, opts);
    if (res.finishReason !== 'error') await this.cache.set(key, { ...res, fromCache: false });
    return res;
  }
}

/** Provider kind `replay`: reads answers from the cache only. Never touches the network. */
export class ReplayProvider implements LlmProvider {
  readonly kind = 'replay' as const;
  readonly model: string;
  private readonly cache: ResponseCache;

  constructor(model: string, cache: ResponseCache) {
    this.model = model;
    this.cache = cache;
  }

  async chat(req: LlmChatRequest): Promise<LlmChatResponse> {
    const key = this.cache.key(this.model, req);
    const hit = await this.cache.get(key);
    if (!hit) {
      throw new LlmError(
        'cache_miss',
        `replay: no cached answer for model "${this.model}" (key ${key.slice(0, 12)}...). ` +
          'Run once in record mode with a real provider first.',
      );
    }
    return asCached(hit);
  }
}
