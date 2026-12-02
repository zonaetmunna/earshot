import { LlmError, httpError } from './errors.ts';

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

/** POST JSON and return the parsed JSON body. Maps every failure to an `LlmError`. */
export async function postJson(
  provider: string,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  opts: { fetch: FetchLike; signal?: AbortSignal; timeoutMs: number },
): Promise<unknown> {
  const timeout = AbortSignal.timeout(opts.timeoutMs);
  const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
  let res: Response;
  try {
    res = await opts.fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal,
    });
  } catch (e) {
    const hint = provider === 'ollama' ? ' Is Ollama running? Start it with `ollama serve`.' : '';
    throw new LlmError(
      'network',
      `${provider}: request to ${originOf(url)} failed: ${(e as Error).message}.${hint}`,
      { cause: e },
    );
  }
  const text = await res.text();
  if (!res.ok) throw httpError(provider, res.status, text, res.headers.get('retry-after'));
  try {
    return JSON.parse(text) as unknown;
  } catch (e) {
    throw new LlmError('bad_response', `${provider}: reply is not JSON: ${text.slice(0, 200)}`, {
      cause: e,
    });
  }
}

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function originOf(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return 'the API';
  }
}
