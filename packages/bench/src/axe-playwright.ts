/**
 * A real axe-core scanner: Chromium (Playwright) + the axe-core browser script.
 * Playwright is loaded lazily, so importing this module does not start a browser.
 */
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { AxeViolationSummarySchema, type AxeViolationSummary } from '@earshot/core';
import { AXE_EXTRA_RULES } from './axe.ts';
import type { AxeScanner } from './harness.ts';

/** The small part of Playwright we use (typed here, because we load it dynamically). */
export interface PwPage {
  goto(url: string, opts?: { waitUntil?: 'load' }): Promise<unknown>;
  addScriptTag(opts: { content: string }): Promise<unknown>;
  evaluate(script: string): Promise<unknown>;
  on(event: 'pageerror', fn: (err: Error) => void): void;
  close(): Promise<void>;
}
export interface PwBrowser {
  newPage(): Promise<PwPage>;
  close(): Promise<void>;
}
interface PwModule {
  chromium: { launch(opts?: { headless?: boolean }): Promise<PwBrowser> };
}

const localRequire = createRequire(import.meta.url);

/** Load Playwright. Throws a clear error if it is missing. */
export async function loadPlaywright(): Promise<PwModule> {
  let path: string;
  try {
    path = localRequire.resolve('playwright');
  } catch (err) {
    throw new Error('bench: playwright is not installed (run pnpm install)', {
      cause: err,
    });
  }
  const mod = (await import(pathToFileURL(path).href)) as Partial<PwModule> & {
    default?: Partial<PwModule>;
  };
  const chromium = mod.chromium ?? mod.default?.chromium;
  if (!chromium) throw new Error('bench: could not load playwright.chromium');
  return { chromium };
}

/** Launch headless Chromium, or explain how to install it. */
export async function launchChromium(): Promise<PwBrowser> {
  const pw = await loadPlaywright();
  try {
    return await pw.chromium.launch({ headless: true });
  } catch (err) {
    throw new Error(
      `bench: cannot start Chromium (${(err as Error).message.split('\n')[0]}). ` +
        'Run: npx playwright install chromium',
      { cause: err },
    );
  }
}

export async function readAxeSource(): Promise<{ source: string; version: string }> {
  const source = await readFile(localRequire.resolve('axe-core/axe.min.js'), 'utf8');
  const pkg = JSON.parse(await readFile(localRequire.resolve('axe-core/package.json'), 'utf8')) as {
    version?: string;
  };
  return { source, version: pkg.version ?? 'unknown' };
}

const ViolationsSchema = z.array(AxeViolationSummarySchema);

/** The script that runs inside the page. It returns short violation summaries. */
export function axeRunScript(extraRules: readonly string[] = AXE_EXTRA_RULES): string {
  const rules = Object.fromEntries(extraRules.map((id) => [id, { enabled: true }]));
  return `axe.run(document, { resultTypes: ['violations'], rules: ${JSON.stringify(rules)} })
    .then((r) => r.violations.map((v) => ({
      id: v.id,
      impact: v.impact ?? null,
      help: v.help,
      targets: v.nodes.map((n) => n.target.map(String).join(' ')),
    })))`;
}

export interface PlaywrightAxeScanner extends AxeScanner {
  close(): Promise<void>;
}

export async function createPlaywrightAxeScanner(
  opts: { settleMs?: number } = {},
): Promise<PlaywrightAxeScanner> {
  const { source, version } = await readAxeSource();
  const browser = await launchChromium();
  return {
    name: `axe-core ${version}`,
    async scan(url: string): Promise<AxeViolationSummary[]> {
      const page = await browser.newPage();
      try {
        await page.goto(url, { waitUntil: 'load' });
        await new Promise((r) => setTimeout(r, opts.settleMs ?? 100));
        await page.addScriptTag({ content: source });
        const raw = await page.evaluate(axeRunScript());
        return ViolationsSchema.parse(raw);
      } finally {
        await page.close();
      }
    },
    close: () => browser.close(),
  };
}
