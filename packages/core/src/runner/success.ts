/**
 * Success checker. It looks at the real page from OUTSIDE the agent (DESIGN.md 3.4).
 * The agent saying "done" never counts; only this check does.
 */
import type { SuccessCheck, SuccessCondition, SuccessResult } from '../types.ts';

/** The few page facts the checker needs. The session gives a Playwright-backed probe. */
export interface SuccessProbe {
  url(): string;
  /** Text a sighted user can see (`innerText` of the body). */
  visibleText(): Promise<string>;
  selectorCount(selector: string): Promise<number>;
}

function globToRegExp(glob: string): RegExp {
  const body = glob
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(body);
}

/**
 * `url_matches` rules:
 * - `re:<regex>` is a regular expression on the full URL;
 * - a pattern with `*` is a glob (any characters) found anywhere in the URL;
 * - anything else must appear in the URL as plain text (for example `/contact/thanks`).
 */
export function urlMatches(url: string, pattern: string): boolean {
  if (pattern.startsWith('re:')) return new RegExp(pattern.slice(3)).test(url);
  if (pattern.includes('*')) return globToRegExp(pattern).test(url);
  return url.includes(pattern);
}

const normSpace = (s: string) => s.replace(/\s+/g, ' ').trim();

async function checkOne(c: SuccessCondition, probe: SuccessProbe): Promise<boolean> {
  switch (c.kind) {
    case 'url_matches':
      return urlMatches(probe.url(), c.pattern);
    case 'text_visible':
      return normSpace(await probe.visibleText()).includes(normSpace(c.text));
    case 'selector_exists':
      return (await probe.selectorCount(c.selector)) > 0;
  }
}

/** Check every condition. A condition that throws counts as not met. */
export async function checkSuccess(
  check: SuccessCheck,
  probe: SuccessProbe,
): Promise<SuccessResult> {
  const matched: boolean[] = [];
  for (const c of check.conditions) {
    try {
      matched.push(await checkOne(c, probe));
    } catch {
      matched.push(false);
    }
  }
  const ok =
    matched.length > 0 && (check.mode === 'any' ? matched.some(Boolean) : matched.every(Boolean));
  return { ok, matched };
}
