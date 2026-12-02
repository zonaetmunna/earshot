/**
 * Perception firewall (DESIGN.md 3.5). This is the only place where runner output
 * becomes something the agent sees. It passes spoken strings only, and it hides
 * test-data values behind their `{{name}}` placeholders.
 */
import { createHash } from 'node:crypto';
import { SrObservationSchema } from '../types.ts';
import type { SrEvent, SrObservation } from '../types.ts';

const PLACEHOLDER_RE = /\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g;

/** Thrown when the agent types a placeholder that is not in `test_data`. */
export class UnknownPlaceholderError extends Error {
  readonly names: string[];
  constructor(names: string[]) {
    super(`unknown test data: ${names.map((n) => `{{${n}}}`).join(', ')}`);
    this.name = 'UnknownPlaceholderError';
    this.names = names;
  }
}

/** Replace `{{name}}` with the real test value. Runner side only. */
export function substitutePlaceholders(text: string, testData: Record<string, string>): string {
  const missing = new Set<string>();
  const out = text.replace(PLACEHOLDER_RE, (whole, name: string) => {
    const value = testData[name];
    if (value === undefined) {
      missing.add(name);
      return whole;
    }
    return value;
  });
  if (missing.size > 0) throw new UnknownPlaceholderError([...missing]);
  return out;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Values shorter than this are masked only as whole words (to keep text readable). */
const SHORT_VALUE = 3;

/**
 * Build a function that hides every test-data value behind its placeholder.
 * Longer values are replaced first, so a value that contains another still masks fully.
 */
export function createMasker(testData: Record<string, string>): (line: string) => string {
  const entries = Object.entries(testData)
    .filter(([, value]) => value.length > 0)
    .sort((a, b) => b[1].length - a[1].length);
  const rules = entries.map(([name, value]) => {
    const body = escapeRegExp(value);
    const source =
      value.length < SHORT_VALUE ? `(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])` : body;
    return { re: new RegExp(source, 'gu'), replacement: `{{${name}}}` };
  });
  return (line) => rules.reduce((acc, r) => acc.replace(r.re, r.replacement), line);
}

/**
 * Make the observation the agent gets. Lines are masked, trimmed and empty lines dropped.
 * The result is validated with the contract schema, so nothing else can slip through.
 */
export function toObservation(
  lines: readonly string[],
  mask: (line: string) => string,
  event?: SrEvent,
): SrObservation {
  const spoken = lines
    .map((l) => mask(String(l).replace(/\s+/g, ' ').trim()))
    .filter((l) => l.length > 0);
  const obs: SrObservation = event === undefined ? { spoken } : { spoken, event };
  return SrObservationSchema.parse(obs);
}

/** The phrase spoken when a new page has loaded (a real screen reader reads the title). */
export function pageLoadedPhrase(title: string): string {
  const t = title.replace(/\s+/g, ' ').trim();
  return `page loaded, ${t.length > 0 ? t : 'untitled page'}`;
}

/** Opaque, short hash of the cursor position. Never put it in a prompt. */
export function hashCursorKey(raw: string): string {
  return createHash('sha256').update(raw).digest('hex').slice(0, 16);
}
