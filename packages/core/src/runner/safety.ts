/**
 * Safety guard: which requests may leave the browser, and which items the agent may
 * not activate (for example "Pay now" or "Delete account").
 */
import type { SafetyRules } from '../types.ts';

/** Schemes that never leave the machine. */
const LOCAL_SCHEMES = new Set(['data:', 'blob:', 'about:']);

function originOf(value: string): string | undefined {
  try {
    const url = new URL(value);
    return url.origin === 'null' ? undefined : url.origin;
  } catch {
    return undefined;
  }
}

/**
 * Build the allow-list check. The start URL's origin is always allowed. Entries in
 * `allowedOrigins` may be full URLs (`https://shop.test/path`); only the origin counts.
 * A `*` entry allows everything.
 */
export function createOriginGuard(
  startUrl: string,
  safety: SafetyRules,
): (requestUrl: string) => boolean {
  if (safety.allowedOrigins.includes('*')) return () => true;
  const allowed = new Set<string>();
  const start = originOf(startUrl);
  if (start) allowed.add(start);
  for (const entry of safety.allowedOrigins) {
    const o = originOf(entry);
    if (o) allowed.add(o);
  }
  return (requestUrl) => {
    let url: URL;
    try {
      url = new URL(requestUrl);
    } catch {
      return false;
    }
    if (LOCAL_SCHEMES.has(url.protocol)) return true;
    return allowed.has(url.origin);
  };
}

/**
 * Return the forbidden name the spoken phrase matches, or undefined.
 * Matching is case-insensitive and ignores extra spaces.
 */
export function forbiddenActivateMatch(
  spokenPhrase: string,
  forbidActivateNames: readonly string[],
): string | undefined {
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
  const phrase = norm(spokenPhrase);
  if (phrase.length === 0) return undefined;
  return forbidActivateNames.find((name) => {
    const n = norm(name);
    return n.length > 0 && phrase.includes(n);
  });
}
