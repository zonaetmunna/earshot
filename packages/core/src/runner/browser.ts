/**
 * Browser setup with fixed settings, so runs repeat well (DESIGN.md 4.6).
 */
import { existsSync } from 'node:fs';
import { chromium } from 'playwright';
import type { Browser, BrowserContextOptions } from 'playwright';

/** Fixed viewport, locale, time zone and reduced motion. */
export const CONTEXT_OPTIONS: BrowserContextOptions = {
  viewport: { width: 1280, height: 800 },
  locale: 'en-US',
  timezoneId: 'UTC',
  reducedMotion: 'reduce',
  colorScheme: 'light',
};

/** True when Playwright's Chromium is installed (`npx playwright install chromium`). */
export function isChromiumInstalled(): boolean {
  try {
    const path = chromium.executablePath();
    return path.length > 0 && existsSync(path);
  } catch {
    return false;
  }
}

/** Launch Chromium with a clear error when it is not installed. */
export async function launchChromium(headless = true): Promise<Browser> {
  if (!isChromiumInstalled()) {
    throw new Error(
      'runner: Chromium for Playwright is not installed. Run: npx playwright install chromium',
    );
  }
  return chromium.launch({ headless });
}
