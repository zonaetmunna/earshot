/**
 * Post-failure DOM inspector (the "reviewer" role in DESIGN.md 3.1).
 *
 * It runs ONLY after a journey has failed. It may read the DOM, the aria snapshot and
 * axe-core results, because its output goes to the report and the diagnoser, never to
 * the agent. The session freezes before calling it (see session.ts).
 */
import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from 'playwright';
import type { AxeViolationSummary } from '../types.ts';
import { HELPER_GLOBAL } from './page-helpers.ts';

/** Facts about one element. `html` is a short, cut-off `outerHTML`. */
export interface ElementFacts {
  tag: string;
  role: string | null;
  /** A rough accessible name: aria-label, aria-labelledby, label, alt, or text. */
  name: string;
  html: string;
  tabIndex: number;
  /** Native button, link, or form control. */
  nativeInteractive: boolean;
  /** Has an `onclick` attribute or a pointer cursor (hint for a fake button). */
  looksClickable: boolean;
  insideDialog: boolean;
}

/** Page-wide counts used by the diagnoser rules. */
export interface PageFacts {
  liveRegions: number;
  headings: number;
  landmarks: number;
  invalidFields: number;
  unlabeledFields: number;
  /** Visible elements that look clickable (pointer cursor or onclick) but have no role. */
  fakeButtons: number;
  openDialogs: number;
  focusInsideDialog: boolean;
  iframes: number;
}

export interface FailureEvidence {
  reason: string;
  url: string;
  title: string;
  /** The element under the virtual cursor when the journey stopped. */
  cursor: ElementFacts | null;
  /** The element with browser focus. */
  focused: ElementFacts | null;
  page: PageFacts;
  /** Playwright aria snapshot of the body, cut to a few KB. */
  ariaSnapshot: string;
  axe: AxeViolationSummary[];
  axeError?: string;
  lastActionError?: string;
  /** One short, plain sentence list for the report. */
  domNote: string;
}

export interface InspectOptions {
  reason: string;
  timeoutMs?: number;
  lastActionError?: string;
  /** Skip axe-core (faster; used by some tests). */
  skipAxe?: boolean;
}

const MAX_ARIA_SNAPSHOT = 4000;
const MAX_AXE_TARGETS = 5;

/**
 * DOM script (a string: the core package has no DOM types). It reads facts about the
 * element under the virtual cursor, the focused element and the whole page.
 */
const COLLECT_SCRIPT = String.raw`
(function () {
  function text(s) { return (s || '').replace(/\s+/g, ' ').trim().slice(0, 120); }
  function nameOf(el) {
    var label = el.getAttribute('aria-label');
    if (label) return text(label);
    var by = el.getAttribute('aria-labelledby');
    if (by) {
      return text(by.split(/\s+/).map(function (id) {
        var t = document.getElementById(id); return t ? t.textContent : '';
      }).join(' '));
    }
    if (el.labels && el.labels.length) return text(el.labels[0].textContent);
    if (el.getAttribute('alt')) return text(el.getAttribute('alt'));
    if (el.getAttribute('title')) return text(el.getAttribute('title'));
    return text(el.textContent);
  }
  function facts(el) {
    if (!el || el === document.body || el === document.documentElement) return null;
    var html = el.outerHTML.replace(/\s+/g, ' ');
    var style = window.getComputedStyle(el);
    return {
      tag: el.tagName.toLowerCase(),
      role: el.getAttribute('role'),
      name: nameOf(el),
      html: html.length > 500 ? html.slice(0, 500) + '...' : html,
      tabIndex: el.tabIndex,
      nativeInteractive: el.matches('a[href],button,input,select,textarea,summary'),
      looksClickable: el.hasAttribute('onclick') || style.cursor === 'pointer',
      insideDialog: !!el.closest('dialog[open],[role=dialog],[role=alertdialog]')
    };
  }
  var cursor = null;
  var helper = globalThis['${HELPER_GLOBAL}'];
  if (helper && helper.isStarted()) cursor = facts(helper.targetElement());
  var fields = Array.prototype.slice.call(
    document.querySelectorAll('input:not([type=hidden]),select,textarea,[role=textbox],[role=combobox]'));
  function hasLabel(f) {
    return (f.labels && f.labels.length > 0) || !!f.getAttribute('aria-label') ||
      !!f.getAttribute('aria-labelledby') || !!f.getAttribute('title');
  }
  var unlabeled = fields.filter(function (f) { return !hasLabel(f); });
  var NATIVE = 'a[href],button,input,select,textarea,summary,label,[role]';
  var fakeButtons = 0;
  var all = document.body ? document.body.querySelectorAll('*') : [];
  for (var i = 0; i < all.length && i < 5000; i++) {
    var el = all[i];
    if (el.closest(NATIVE)) continue;
    var cs = window.getComputedStyle(el);
    if (!(el.hasAttribute('onclick') || cs.cursor === 'pointer')) continue;
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    var parent = el.parentElement;
    // Count only the outermost element, not every child that inherits the cursor.
    if (parent && parent !== document.body && window.getComputedStyle(parent).cursor === 'pointer' &&
      !parent.closest(NATIVE)) continue;
    fakeButtons++;
  }
  var dialogs = document.querySelectorAll('dialog[open],[role=dialog]:not([hidden]),[role=alertdialog]:not([hidden])');
  var active = document.activeElement;
  return {
    url: location.href,
    title: document.title,
    cursor: cursor,
    focused: facts(active),
    page: {
      liveRegions: document.querySelectorAll('[aria-live]:not([aria-live=off]),[role=status],[role=alert],[role=log],output').length,
      headings: document.querySelectorAll('h1,h2,h3,h4,h5,h6,[role=heading]').length,
      landmarks: document.querySelectorAll('main,nav,header,footer,aside,[role=main],[role=navigation],[role=banner],[role=contentinfo],[role=complementary],[role=region],[role=search]').length,
      invalidFields: document.querySelectorAll('[aria-invalid=true],:invalid:not(form):not(fieldset)').length,
      unlabeledFields: unlabeled.length,
      fakeButtons: fakeButtons,
      openDialogs: dialogs.length,
      focusInsideDialog: !!(active && active.closest && active.closest('dialog[open],[role=dialog],[role=alertdialog]')),
      iframes: document.querySelectorAll('iframe').length
    }
  };
})()
`;

type CollectedFacts = Pick<FailureEvidence, 'url' | 'title' | 'cursor' | 'focused' | 'page'>;

/** Short axe-core summary (only the fields the report needs). */
export function summarizeAxe(
  violations: readonly {
    id: string;
    impact?: string | null;
    help: string;
    nodes: readonly { target: readonly unknown[] }[];
  }[],
): AxeViolationSummary[] {
  const impacts = new Set(['minor', 'moderate', 'serious', 'critical']);
  return violations.map((v) => ({
    id: v.id,
    impact: v.impact && impacts.has(v.impact) ? (v.impact as AxeViolationSummary['impact']) : null,
    help: v.help,
    targets: v.nodes
      .slice(0, MAX_AXE_TARGETS)
      .map((n) => n.target.map((t) => (Array.isArray(t) ? t.join(' ') : String(t))).join(' ')),
  }));
}

/** Plain-language note for the report, built from the facts. */
export function buildDomNote(e: Omit<FailureEvidence, 'domNote'>): string {
  const notes: string[] = [];
  const c = e.cursor;
  if (c) {
    const role = c.role ? ` role="${c.role}"` : ' (no role)';
    const name = c.name ? `"${c.name}"` : 'no name';
    notes.push(`Stopped on <${c.tag}>${role} with ${name}.`);
    if (c.looksClickable && !c.nativeInteractive && c.role === null) {
      notes.push('It looks clickable but is not a button or link.');
    }
  }
  if (e.page.openDialogs > 0 && !e.page.focusInsideDialog) {
    notes.push('A dialog is open but focus is outside it.');
  }
  if (e.page.unlabeledFields > 0)
    notes.push(`${e.page.unlabeledFields} form field(s) have no label.`);
  if (e.page.invalidFields > 0 && e.page.liveRegions === 0) {
    notes.push('There are invalid fields but no live region to announce errors.');
  }
  if (e.page.fakeButtons > 0) {
    notes.push(`${e.page.fakeButtons} element(s) look clickable but are not buttons or links.`);
  }
  if (e.page.headings === 0) notes.push('The page has no headings.');
  if (e.lastActionError) notes.push(`Last real input failed (${e.lastActionError}).`);
  if (e.axe.length > 0) notes.push(`axe-core found ${e.axe.length} rule violation(s).`);
  return notes.length > 0 ? notes.join(' ') : 'No clear DOM problem found near the stop point.';
}

/** Collect evidence from the page. Never throws for a single broken source. */
export async function inspectFailure(page: Page, opts: InspectOptions): Promise<FailureEvidence> {
  const timeout = opts.timeoutMs ?? 5000;
  const facts = await page.evaluate<CollectedFacts>(COLLECT_SCRIPT);

  let ariaSnapshot: string;
  try {
    ariaSnapshot = await page.locator('body').ariaSnapshot({ timeout });
    if (ariaSnapshot.length > MAX_ARIA_SNAPSHOT) {
      ariaSnapshot = `${ariaSnapshot.slice(0, MAX_ARIA_SNAPSHOT)}\n...`;
    }
  } catch (err) {
    ariaSnapshot = `(aria snapshot failed: ${(err as Error).message.split('\n')[0] ?? ''})`;
  }

  let axe: AxeViolationSummary[] = [];
  let axeError: string | undefined;
  if (!opts.skipAxe) {
    try {
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
        .analyze();
      axe = summarizeAxe(results.violations);
    } catch (err) {
      axeError = (err as Error).message.split('\n')[0] ?? 'axe-core failed';
    }
  }

  const base: Omit<FailureEvidence, 'domNote'> = {
    reason: opts.reason,
    ...facts,
    ariaSnapshot,
    axe,
    ...(axeError === undefined ? {} : { axeError }),
    ...(opts.lastActionError === undefined ? {} : { lastActionError: opts.lastActionError }),
  };
  return { ...base, domNote: buildDomNote(base) };
}

/** The part of the evidence that goes into `Finding.evidence.diagnoser`. */
export function toDiagnoserEvidence(e: FailureEvidence): {
  axe: AxeViolationSummary[];
  domNote: string;
} {
  return { axe: e.axe, domNote: e.domNote };
}
