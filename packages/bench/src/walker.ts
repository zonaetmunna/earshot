/**
 * Run a scripted keyboard walker (from `apps/fixtures/src/walkers.ts`) on a real page.
 * It finds controls only by accessible role/name or label and uses only the keyboard.
 */

export type WalkStep = { optional?: boolean } & (
  | { fill: string; value: string }
  | { press: string; name: string; key?: string }
  | { key: string }
  | { wait: number }
);

/** The part of a Playwright Locator we use. */
export interface WalkerLocator {
  first(): WalkerLocator;
  focus(opts?: { timeout?: number }): Promise<void>;
  waitFor(opts: { state: 'visible'; timeout?: number }): Promise<void>;
}

/** The part of a Playwright Page we use. */
export interface WalkerPage {
  goto(url: string, opts?: { waitUntil?: 'load' }): Promise<unknown>;
  getByRole(role: never, opts: { name: string; exact?: boolean }): WalkerLocator;
  getByLabel(text: string, opts?: { exact?: boolean }): WalkerLocator;
  getByText(text: string): WalkerLocator;
  keyboard: { press(key: string): Promise<void>; type(text: string): Promise<void> };
  waitForTimeout(ms: number): Promise<void>;
}

export interface WalkResult {
  ok: boolean;
  /** 0-based index of the step that failed, if a step failed. */
  failedStep?: number;
  error?: string;
}

export interface WalkOptions {
  /** How long to wait for each control (ms). Default 1000. */
  timeout?: number;
}

const firstLine = (err: unknown) =>
  (err instanceof Error ? err.message : String(err)).split('\n')[0] ?? 'unknown error';

/** Hidden controls cannot be used, so wait until the control is visible, then focus it. */
async function focusVisible(locator: WalkerLocator, timeout: number): Promise<void> {
  await locator.waitFor({ state: 'visible', timeout });
  await locator.focus({ timeout });
}

export async function runWalker(
  page: WalkerPage,
  url: string,
  steps: readonly WalkStep[],
  successText: string,
  opts: WalkOptions = {},
): Promise<WalkResult> {
  const timeout = opts.timeout ?? 1000;
  await page.goto(url, { waitUntil: 'load' });
  for (const [i, step] of steps.entries()) {
    try {
      if ('fill' in step) {
        await focusVisible(page.getByLabel(step.fill, { exact: true }).first(), timeout);
        await page.keyboard.type(step.value);
      } else if ('press' in step) {
        const role = step.press as never;
        await focusVisible(page.getByRole(role, { name: step.name, exact: true }).first(), timeout);
        await page.keyboard.press(step.key ?? 'Enter');
      } else if ('key' in step) {
        await page.keyboard.press(step.key);
      } else {
        await page.waitForTimeout(step.wait);
      }
    } catch (err) {
      if (step.optional) continue;
      return { ok: false, failedStep: i, error: firstLine(err) };
    }
  }
  try {
    await page.getByText(successText).first().waitFor({ state: 'visible', timeout });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: `success text not visible: ${firstLine(err)}` };
  }
}
