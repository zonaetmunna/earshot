/**
 * Browser checks of the fixture site (headless Chromium, no LLM, no network).
 * Skipped with a message when Chromium is not installed.
 *
 * 1. Every page loads every variant without a JavaScript error.
 * 2. The keyboard walkers: every clean variant can be done with the keyboard and accessible
 *    names only; blocking variants fail unless an override explains why not.
 * 3. axe-core finds no mapped violation on clean start pages (no false positives for axe
 *    caused by sloppy fixtures).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  PAGES_DIR,
  buildManifest,
  startFixtureServer,
  walkerCases,
  type FixtureServer,
} from '@earshot/fixtures';
import { axeToFindings } from '../src/axe.ts';
import {
  axeRunScript,
  launchChromium,
  readAxeSource,
  type PwBrowser,
} from '../src/axe-playwright.ts';
import { runWalker, type WalkerPage } from '../src/walker.ts';

let browser: PwBrowser | undefined;
let skipReason = '';
try {
  browser = await launchChromium();
} catch (err) {
  skipReason = (err as Error).message;
  console.warn(`browser tests skipped: ${skipReason}`);
}

describe.skipIf(!browser)('fixture site in Chromium', () => {
  let server: FixtureServer;
  beforeAll(async () => {
    server = await startFixtureServer({ root: PAGES_DIR });
  });
  afterAll(async () => {
    await server.close();
    await browser?.close();
  });

  it('loads every case without a page error or unknown-variant warning', async () => {
    const page = await browser!.newPage();
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    for (const c of buildManifest().cases) {
      await page.goto(`${server.url}/${c.page}`, { waitUntil: 'load' });
      const variant = await page.evaluate('document.documentElement.dataset.variant');
      expect(variant, c.id).toBe(c.variant);
      const warned = await page.evaluate("document.body.innerText.includes('Unknown variant')");
      expect(warned, c.id).toBe(false);
    }
    await page.close();
    expect(errors).toEqual([]);
  }, 60_000);

  it('walkers pass clean flows and fail blocking ones', async () => {
    const outcomes: string[] = [];
    for (const c of walkerCases()) {
      if (c.expect === 'skip') continue;
      const page = await browser!.newPage();
      const res = await runWalker(
        page as unknown as WalkerPage,
        `${server.url}/flows/${c.flow}.html?variant=${c.variant}`,
        c.steps,
        c.successText,
        { timeout: 750 },
      );
      await page.close();
      const got = res.ok ? 'pass' : 'fail';
      if (got !== c.expect) {
        outcomes.push(`${c.caseId}: expected ${c.expect}, got ${got} (${res.error ?? ''})`);
      }
    }
    expect(outcomes).toEqual([]);
  }, 180_000);

  it('axe-core finds no mapped barrier on clean start pages', async () => {
    const { source } = await readAxeSource();
    const problems: string[] = [];
    for (const c of buildManifest().cases.filter((x) => x.variant === 'clean')) {
      const page = await browser!.newPage();
      await page.goto(`${server.url}/${c.page}`, { waitUntil: 'load' });
      await page.addScriptTag({ content: source });
      const raw = (await page.evaluate(axeRunScript())) as Parameters<typeof axeToFindings>[0];
      await page.close();
      const { findings, unmapped } = axeToFindings(raw);
      for (const f of findings) problems.push(`${c.id}: ${f.cause}`);
      for (const v of unmapped) problems.push(`${c.id}: unmapped ${v.id} (${v.help})`);
    }
    expect(problems).toEqual([]);
  }, 120_000);
});

describe.skipIf(!!browser)('fixture site in Chromium (skipped)', () => {
  it('needs Chromium', () => {
    expect(skipReason).not.toBe('');
  });
});
