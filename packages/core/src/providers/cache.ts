import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { LlmChatRequest, LlmChatResponse, ResponseCache } from '../types.ts';

/** Bump this when the key format changes, so old entries are not reused by mistake. */
const CACHE_KEY_VERSION = 1;

/** JSON with sorted object keys, so equal requests always give the same text. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(',')}}`;
}

/** sha256 of (model + the parts of the request that change the answer). */
export function cacheKey(model: string, req: LlmChatRequest): string {
  const material = stableStringify({
    v: CACHE_KEY_VERSION,
    model,
    messages: req.messages,
    tools: req.tools,
    toolChoice: req.toolChoice,
    maxOutputTokens: req.maxOutputTokens,
    temperature: req.temperature,
  });
  return createHash('sha256').update(material).digest('hex');
}

/** In-memory cache. Good for tests and for one process. */
export class MemoryResponseCache implements ResponseCache {
  private readonly map = new Map<string, LlmChatResponse>();

  key(model: string, req: LlmChatRequest): string {
    return cacheKey(model, req);
  }

  get(key: string): Promise<LlmChatResponse | undefined> {
    const v = this.map.get(key);
    return Promise.resolve(v === undefined ? undefined : structuredClone(v));
  }

  set(key: string, value: LlmChatResponse): Promise<void> {
    this.map.set(key, structuredClone(value));
    return Promise.resolve();
  }

  get size(): number {
    return this.map.size;
  }
}

interface CacheFile {
  key: string;
  model: string;
  savedAt: string;
  response: LlmChatResponse;
}

/**
 * Cache on disk: one JSON file per answer, `<dir>/<key>.json`.
 * Commit a cache folder to make tests and CI replay real runs at zero cost.
 */
export class FileResponseCache implements ResponseCache {
  readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
  }

  key(model: string, req: LlmChatRequest): string {
    return cacheKey(model, req);
  }

  private pathFor(key: string): string {
    if (!/^[a-f0-9]{16,128}$/.test(key)) throw new Error(`cache: bad key "${key}"`);
    return join(this.dir, `${key}.json`);
  }

  async get(key: string): Promise<LlmChatResponse | undefined> {
    let text: string;
    try {
      text = await readFile(this.pathFor(key), 'utf8');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw e;
    }
    try {
      const file = JSON.parse(text) as CacheFile;
      return file.response;
    } catch (e) {
      throw new Error(`cache: file for key ${key} is not valid JSON`, { cause: e });
    }
  }

  async set(key: string, value: LlmChatResponse): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const file: CacheFile = {
      key,
      model: value.model,
      savedAt: new Date().toISOString(),
      response: value,
    };
    const target = this.pathFor(key);
    const tmp = `${target}.${process.pid}.tmp`;
    await writeFile(tmp, `${JSON.stringify(file, null, 2)}\n`, 'utf8');
    await rename(tmp, target);
  }
}
