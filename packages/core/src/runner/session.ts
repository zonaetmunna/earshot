/**
 * The Playwright journey session: one browser page with the virtual screen reader.
 *
 * - Navigation commands run in the page through the virtual screen reader.
 * - `activate`, `type_text`, `press_key` and Tab use Playwright's real input on the
 *   element under the virtual cursor (hybrid executor, DESIGN.md 3.3).
 * - Every result goes through the perception firewall (`toObservation`): spoken lines
 *   only, test-data values masked.
 * - After a failed journey, `collectFailureEvidence` may read the DOM for the report.
 *   After that call the session refuses agent commands, so evidence never reaches the agent.
 */
import type { Browser, BrowserContext, ElementHandle, Page } from 'playwright';
import { SrCommandSchema } from '../types.ts';
import type {
  JourneySession,
  JourneySessionOptions,
  SrCommand,
  SrEvent,
  SrObservation,
  SuccessResult,
  TaskSpec,
} from '../types.ts';
import { CONTEXT_OPTIONS, launchChromium } from './browser.ts';
import { virtualScreenReaderScript } from './browser-bundle.ts';
import { planCommand } from './commands.ts';
import type { InputPlan, NavPlan } from './commands.ts';
import { inspectFailure } from './inspector.ts';
import type { FailureEvidence } from './inspector.ts';
import { HELPER_GLOBAL, PAGE_HELPER_SCRIPT } from './page-helpers.ts';
import type { PageDrainResult, PageNavResult, PageTargetInfo } from './page-helpers.ts';
import {
  UnknownPlaceholderError,
  createMasker,
  hashCursorKey,
  pageLoadedPhrase,
  substitutePlaceholders,
  toObservation,
} from './perception.ts';
import { createOriginGuard, forbiddenActivateMatch } from './safety.ts';
import { checkSuccess } from './success.ts';

/** Runner-only options on top of the contract's `JourneySessionOptions`. */
export interface RunnerSessionOptions extends JourneySessionOptions {
  /** Reuse a browser (the session then does not close it). */
  browser?: Browser;
  /** Max wait for one real input action (click, fill). Default 3000 ms. */
  actionTimeoutMs?: number;
  /** Max wait for a page load. Default 15000 ms. */
  navigationTimeoutMs?: number;
}

interface StepOutcome {
  lines: string[];
  event?: SrEvent;
}

/** The helper object the page script installs (called through `page.evaluate`). */
interface PageHelper {
  isStarted(): boolean;
  start(): Promise<{ title: string }>;
  nav(plan: NavPlan): Promise<PageNavResult>;
  drain(): Promise<PageDrainResult>;
  refresh(): Promise<void>;
  cursorPhrase(): Promise<string>;
  targetInfo(): PageTargetInfo;
  targetElement(): unknown;
}

type HelperHost = Record<string, PageHelper | undefined>;

/** The element under the virtual cursor, as a Playwright handle. */
interface Target {
  info: PageTargetInfo;
  element: ElementHandle | null;
  dispose(): Promise<void>;
}

const LIVE_LINE = /^(polite|assertive): /;

function firstLine(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.split('\n')[0] ?? '';
}

const EVENT_PRIORITY: readonly SrEvent[] = [
  'blocked_by_safety',
  'not_testable',
  'page_loaded',
  'no_more_items',
];

function outcomeOf(lines: string[], event: SrEvent | undefined): StepOutcome {
  return event === undefined ? { lines } : { lines, event };
}

function pickEvent(...events: (SrEvent | undefined)[]): SrEvent | undefined {
  return EVENT_PRIORITY.find((e) => events.includes(e));
}

function isContextLost(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /Execution context was destroyed|Cannot find context|navigation|Target closed|frame was detached/i.test(
    msg,
  );
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class PlaywrightJourneySession implements JourneySession {
  private readonly log: string[] = [];
  private readonly mask: (line: string) => string;
  private readonly settleMs: number;
  private readonly actionTimeoutMs: number;
  private readonly navigationTimeoutMs: number;
  private readonly guard: (url: string) => boolean;
  private docIndex = 0;
  private lastCursorKey = '';
  private blockedNavigation = false;
  private closed = false;
  private frozen = false;
  private lastActionError: string | undefined;

  private readonly task: TaskSpec;
  private readonly browser: Browser;
  private readonly ownsBrowser: boolean;
  private readonly context: BrowserContext;
  private readonly page: Page;

  private constructor(
    task: TaskSpec,
    browser: Browser,
    ownsBrowser: boolean,
    context: BrowserContext,
    page: Page,
    opts: RunnerSessionOptions,
  ) {
    this.task = task;
    this.browser = browser;
    this.ownsBrowser = ownsBrowser;
    this.context = context;
    this.page = page;
    this.mask = createMasker(task.testData);
    this.settleMs = opts.settleMs ?? 300;
    this.actionTimeoutMs = opts.actionTimeoutMs ?? 3000;
    this.navigationTimeoutMs = opts.navigationTimeoutMs ?? 15000;
    this.guard = createOriginGuard(task.startUrl, task.safety);
  }

  /** Open a browser context with the screen reader and the safety guard installed. */
  static async create(opts: RunnerSessionOptions): Promise<PlaywrightJourneySession> {
    const browser = opts.browser ?? (await launchChromium(opts.headless ?? true));
    const ownsBrowser = opts.browser === undefined;
    let context: BrowserContext | undefined;
    try {
      context = await browser.newContext(CONTEXT_OPTIONS);
      await context.addInitScript({ content: virtualScreenReaderScript() });
      await context.addInitScript({ content: PAGE_HELPER_SCRIPT });
      const page = await context.newPage();
      const session = new PlaywrightJourneySession(
        opts.task,
        browser,
        ownsBrowser,
        context,
        page,
        opts,
      );
      await session.installGuards();
      return session;
    } catch (err) {
      await context?.close().catch(() => undefined);
      if (ownsBrowser) await browser.close().catch(() => undefined);
      throw err;
    }
  }

  // ---------------------------------------------------------------------------
  // ScreenReaderSession / JourneySession
  // ---------------------------------------------------------------------------

  async start(url: string): Promise<SrObservation> {
    this.assertUsable();
    await this.page.goto(url, { waitUntil: 'load', timeout: this.navigationTimeoutMs });
    const phrase = await this.ensureStarted();
    return this.observe({ lines: phrase ? [phrase] : [], event: 'page_loaded' });
  }

  async perform(cmd: SrCommand): Promise<SrObservation> {
    this.assertUsable();
    const command = SrCommandSchema.parse(cmd);
    const loaded = await this.ensureStarted();
    const plan = planCommand(command);
    const outcome =
      plan.kind === 'nav' ? await this.runNav(plan.plan) : await this.runInput(plan.plan);
    if (loaded) {
      return this.observe(
        outcomeOf([loaded, ...outcome.lines], pickEvent('page_loaded', outcome.event)),
      );
    }
    return this.observe(outcome);
  }

  spoken(): readonly string[] {
    return [...this.log];
  }

  cursorKey(): string {
    return this.lastCursorKey;
  }

  async checkSuccess(): Promise<SuccessResult> {
    if (this.closed) throw new Error('runner: session is closed');
    const page = this.page;
    return checkSuccess(this.task.success, {
      url: () => page.url(),
      visibleText: () => page.locator('body').innerText({ timeout: this.actionTimeoutMs }),
      selectorCount: (selector) => page.locator(selector).count(),
    });
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await this.context.close().catch(() => undefined);
    if (this.ownsBrowser) await this.browser.close().catch(() => undefined);
  }

  // ---------------------------------------------------------------------------
  // Runner-only API (never give this object to the agent loop untyped)
  // ---------------------------------------------------------------------------

  /**
   * Collect DOM evidence after a failed journey (for the report and diagnoser).
   * After this call `start` and `perform` throw: the agent must not continue.
   */
  async collectFailureEvidence(reason: string): Promise<FailureEvidence> {
    if (this.closed) throw new Error('runner: session is closed');
    this.frozen = true;
    return inspectFailure(this.page, {
      reason,
      timeoutMs: this.actionTimeoutMs,
      ...(this.lastActionError === undefined ? {} : { lastActionError: this.lastActionError }),
    });
  }

  // ---------------------------------------------------------------------------
  // Internals
  // ---------------------------------------------------------------------------

  private assertUsable(): void {
    if (this.closed) throw new Error('runner: session is closed');
    if (this.frozen) {
      throw new Error('runner: the journey has ended; failure evidence was collected');
    }
  }

  private async installGuards(): Promise<void> {
    this.page.setDefaultTimeout(this.actionTimeoutMs);
    this.page.setDefaultNavigationTimeout(this.navigationTimeoutMs);
    await this.context.route('**/*', async (route) => {
      const request = route.request();
      if (this.guard(request.url())) {
        await route.continue();
        return;
      }
      if (request.isNavigationRequest() && request.frame() === this.page.mainFrame()) {
        // "204 No Content" makes the browser stay on the current page. An abort would
        // show Chromium's error page instead.
        this.blockedNavigation = true;
        await route.fulfill({ status: 204, body: '' });
        return;
      }
      await route.abort('blockedbyclient');
    });
  }

  private observe(outcome: StepOutcome): SrObservation {
    const obs = toObservation(outcome.lines, this.mask, outcome.event);
    this.log.push(...obs.spoken);
    return obs;
  }

  /** Run a page call. Retries once if a navigation destroyed the page context. */
  private async retry<R>(run: () => Promise<R>): Promise<R> {
    try {
      return await run();
    } catch (err) {
      if (!isContextLost(err)) throw err;
      await this.page
        .waitForLoadState('load', { timeout: this.navigationTimeoutMs })
        .catch(() => undefined);
      return run();
    }
  }

  private helperStarted(): Promise<boolean> {
    return this.retry(() =>
      this.page.evaluate((g) => {
        const h = (globalThis as unknown as HelperHost)[g];
        return h !== undefined && h.isStarted();
      }, HELPER_GLOBAL),
    );
  }

  /**
   * Start the screen reader in the current document if it is not running yet (a new
   * page). Returns "page loaded, <title>" when it started, otherwise undefined.
   */
  private async ensureStarted(): Promise<string | undefined> {
    if (await this.helperStarted()) return undefined;
    await this.page
      .waitForLoadState('load', { timeout: this.navigationTimeoutMs })
      .catch(() => undefined);
    const { title } = await this.retry(() =>
      this.page.evaluate((g) => {
        const h = (globalThis as unknown as HelperHost)[g];
        if (h === undefined) throw new Error('Earshot page helper is missing');
        return h.start();
      }, HELPER_GLOBAL),
    );
    this.docIndex += 1;
    const drained = await this.drain();
    this.updateCursorKey(drained.cursorKey);
    return pageLoadedPhrase(title);
  }

  private updateCursorKey(raw: string): void {
    this.lastCursorKey = hashCursorKey(`${this.docIndex}|${raw}`);
  }

  private drain(): Promise<PageDrainResult> {
    return this.retry(() =>
      this.page.evaluate((g) => {
        const h = (globalThis as unknown as HelperHost)[g];
        if (h === undefined) return { lines: [], cursorKey: '' };
        return h.drain();
      }, HELPER_GLOBAL),
    );
  }

  private async runNav(plan: NavPlan): Promise<StepOutcome> {
    const res = await this.page.evaluate(
      ([g, p]) => {
        const h = (globalThis as unknown as HelperHost)[g];
        if (h === undefined) throw new Error('Earshot page helper is missing');
        return h.nav(p);
      },
      [HELPER_GLOBAL, plan] as const,
    );
    this.updateCursorKey(res.cursorKey);
    return outcomeOf(res.lines, res.event);
  }

  private async cursorPhrase(): Promise<string> {
    return this.page.evaluate((g) => {
      const h = (globalThis as unknown as HelperHost)[g];
      return h === undefined ? Promise.resolve('') : h.cursorPhrase();
    }, HELPER_GLOBAL);
  }

  /**
   * The element under the virtual cursor, as a Playwright handle (runner side only).
   * The caller must call `dispose()` on the result.
   */
  private async target(): Promise<Target> {
    const info = await this.page.evaluate((g) => {
      const h = (globalThis as unknown as HelperHost)[g];
      if (h === undefined) throw new Error('Earshot page helper is missing');
      return h.targetInfo();
    }, HELPER_GLOBAL);
    const handle = await this.page.evaluateHandle((g) => {
      const h = (globalThis as unknown as HelperHost)[g];
      return h === undefined ? null : h.targetElement();
    }, HELPER_GLOBAL);
    const element = handle.asElement();
    if (element === null) {
      await handle.dispose();
      return { info: { ...info, found: false }, element: null, dispose: () => Promise.resolve() };
    }
    return {
      info,
      element,
      dispose: () => element.dispose().catch(() => undefined),
    };
  }

  /**
   * Move browser focus to the item under the virtual cursor (a real screen reader does
   * this in browse mode). The re-announcement this causes is dropped; live lines stay.
   */
  private async syncFocus(t: Target): Promise<string[]> {
    if (t.element === null || !t.info.focusable || t.info.focused) return [];
    await t.element.focus().catch(() => undefined);
    const drained = await this.drain();
    return drained.lines.filter((l) => LIVE_LINE.test(l));
  }

  private async runInput(plan: InputPlan): Promise<StepOutcome> {
    this.blockedNavigation = false;
    this.lastActionError = undefined;
    const pre = await this.executeInput(plan);
    if (pre.event === 'blocked_by_safety') return pre;
    await sleep(this.settleMs);

    const lines = [...pre.lines];
    let event: SrEvent | undefined = pre.event;
    const loaded = await this.ensureStarted();
    if (loaded) {
      // New document: what the old page said before it unloaded is gone, like in a real
      // screen reader. Keep only the runner's own lines (for example a typed echo).
      const keep = plan.op === 'type' ? pre.lines : [];
      lines.length = 0;
      lines.push(...keep, loaded);
      event = pickEvent(event, 'page_loaded');
    } else {
      await this.retry(() =>
        this.page.evaluate(
          (g) => (globalThis as unknown as HelperHost)[g]?.refresh(),
          HELPER_GLOBAL,
        ),
      );
      const drained = await this.drain();
      this.updateCursorKey(drained.cursorKey);
      lines.push(...drained.lines);
    }
    if (this.blockedNavigation) {
      lines.push('blocked: that page is outside the allowed sites');
      event = pickEvent(event, 'blocked_by_safety');
    }
    return outcomeOf(lines, event);
  }

  /** Do the real input. Returns lines spoken BEFORE the page settles. */
  private async executeInput(plan: InputPlan): Promise<StepOutcome> {
    const kb = this.page.keyboard;
    switch (plan.op) {
      case 'activate': {
        const phrase = await this.cursorPhrase();
        const hit = forbiddenActivateMatch(phrase, this.task.safety.forbidActivateNames);
        if (hit !== undefined) {
          return {
            lines: [`blocked by safety rule: "${hit}" may not be activated`],
            event: 'blocked_by_safety',
          };
        }
        const t = await this.target();
        try {
          if (t.element === null) return { lines: ['nothing to activate here'] };
          await t.element.click({ timeout: this.actionTimeoutMs });
        } catch (err) {
          // Nothing happens for the user. The stuck detector sees a silent control.
          this.lastActionError = `click failed: ${firstLine(err)}`;
        } finally {
          await t.dispose();
        }
        return { lines: [] };
      }
      case 'type': {
        let value: string;
        try {
          value = substitutePlaceholders(plan.text, this.task.testData);
        } catch (err) {
          if (err instanceof UnknownPlaceholderError) return { lines: [err.message] };
          throw err;
        }
        const t = await this.target();
        try {
          if (t.element === null || !t.info.editable) return { lines: ['not an edit field'] };
          await t.element.fill(value, { timeout: this.actionTimeoutMs });
        } catch (err) {
          this.lastActionError = `fill failed: ${firstLine(err)}`;
          return { lines: ['cannot type here'] };
        } finally {
          await t.dispose();
        }
        // Echo what was typed, like a screen reader. Masking turns values into {{name}}.
        return { lines: [value] };
      }
      case 'key': {
        const t = await this.target();
        const live = await this.syncFocus(t).finally(() => t.dispose());
        await kb.press(plan.key);
        return { lines: live };
      }
      case 'tab': {
        const t = await this.target();
        const live = await this.syncFocus(t).finally(() => t.dispose());
        await kb.press(plan.shift ? 'Shift+Tab' : 'Tab');
        return { lines: live };
      }
    }
  }
}

/** Factory from the contract. Returns the session typed as `JourneySession`. */
export async function createPlaywrightSession(
  opts: RunnerSessionOptions,
): Promise<PlaywrightJourneySession> {
  return PlaywrightJourneySession.create(opts);
}
