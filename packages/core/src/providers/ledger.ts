import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { z } from 'zod';
import {
  EMPTY_USAGE,
  LlmUsageSchema,
  type LlmChatRequest,
  type LlmChatResponse,
  type LlmProvider,
  type LlmUsage,
  type ProviderKind,
} from '../types.ts';
import { systemClock, type Clock } from './clock.ts';
import { LlmError } from './errors.ts';

export function addUsage(a: LlmUsage, b: LlmUsage): LlmUsage {
  return {
    requests: a.requests + b.requests,
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cachedRequests: a.cachedRequests + b.cachedRequests,
  };
}

export function sumUsage(list: readonly LlmUsage[]): LlmUsage {
  return list.reduce(addUsage, { ...EMPTY_USAGE });
}

/** Daily limits for one provider (free tiers usually limit requests per day). */
export interface DailyLimit {
  requests?: number;
  tokens?: number;
}

const LedgerFileSchema = z.object({
  version: z.literal(1),
  /** `days[YYYY-MM-DD][provider/model] = usage` */
  days: z.record(z.string(), z.record(z.string(), LlmUsageSchema)),
});
type LedgerFile = z.infer<typeof LedgerFileSchema>;

/**
 * Counts requests and tokens per provider and per day (no dollars: zero-cost rule).
 * Save it to `~/.earshot/ledger.json` to keep daily counts across runs.
 */
export class UsageLedger {
  private data: LedgerFile = { version: 1, days: {} };
  private readonly clock: Clock;

  constructor(clock: Clock = systemClock) {
    this.clock = clock;
  }

  private day(): string {
    return new Date(this.clock.now()).toISOString().slice(0, 10);
  }

  static providerKey(kind: ProviderKind, model: string): string {
    return `${kind}/${model}`;
  }

  record(kind: ProviderKind, model: string, usage: LlmUsage): void {
    const day = this.day();
    const bucket = (this.data.days[day] ??= {});
    const key = UsageLedger.providerKey(kind, model);
    bucket[key] = addUsage(bucket[key] ?? EMPTY_USAGE, usage);
  }

  /** Today's usage for one provider. */
  today(kind: ProviderKind, model: string): LlmUsage {
    return this.data.days[this.day()]?.[UsageLedger.providerKey(kind, model)] ?? { ...EMPTY_USAGE };
  }

  /** Usage per provider over all days. */
  byProvider(): Record<string, LlmUsage> {
    const out: Record<string, LlmUsage> = {};
    for (const bucket of Object.values(this.data.days)) {
      for (const [k, u] of Object.entries(bucket)) out[k] = addUsage(out[k] ?? EMPTY_USAGE, u);
    }
    return out;
  }

  total(): LlmUsage {
    return sumUsage(Object.values(this.byProvider()));
  }

  /** Throws `budget_exhausted` if today's usage already hit the limit. */
  assertWithin(kind: ProviderKind, model: string, limit: DailyLimit): void {
    const u = this.today(kind, model);
    if (limit.requests !== undefined && u.requests >= limit.requests) {
      throw new LlmError(
        'budget_exhausted',
        `ledger: ${kind}/${model} used ${u.requests} of ${limit.requests} requests today`,
      );
    }
    if (limit.tokens !== undefined && u.inputTokens + u.outputTokens >= limit.tokens) {
      throw new LlmError(
        'budget_exhausted',
        `ledger: ${kind}/${model} used ${u.inputTokens + u.outputTokens} of ${limit.tokens} tokens today`,
      );
    }
  }

  toJSON(): LedgerFile {
    return structuredClone(this.data);
  }

  static fromJSON(value: unknown, clock?: Clock): UsageLedger {
    const ledger = new UsageLedger(clock);
    ledger.data = LedgerFileSchema.parse(value);
    return ledger;
  }

  /** Load from a JSON file. A missing file gives an empty ledger. */
  static async load(path: string, clock?: Clock): Promise<UsageLedger> {
    try {
      return UsageLedger.fromJSON(JSON.parse(await readFile(path, 'utf8')), clock);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return new UsageLedger(clock);
      throw new Error(`ledger: cannot read ${path}`, { cause: e });
    }
  }

  async save(path: string): Promise<void> {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, `${JSON.stringify(this.data, null, 2)}\n`, 'utf8');
  }
}

/** Wraps a provider: checks the daily limit before each call and records usage after. */
export class LedgerProvider implements LlmProvider {
  readonly kind: ProviderKind;
  readonly model: string;
  private readonly inner: LlmProvider;
  private readonly ledger: UsageLedger;
  private readonly limit: DailyLimit;

  constructor(inner: LlmProvider, ledger: UsageLedger, limit: DailyLimit = {}) {
    this.inner = inner;
    this.ledger = ledger;
    this.limit = limit;
    this.kind = inner.kind;
    this.model = inner.model;
  }

  async chat(req: LlmChatRequest, opts?: { signal?: AbortSignal }): Promise<LlmChatResponse> {
    this.ledger.assertWithin(this.kind, this.model, this.limit);
    const res = await this.inner.chat(req, opts);
    this.ledger.record(this.kind, this.model, res.usage);
    return res;
  }
}
