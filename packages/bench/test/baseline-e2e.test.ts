/**
 * End to end with no LLM: the fixture server, the real runner (Chromium + virtual screen
 * reader), the agent loop with the rule-based BaselineAgent, and the diagnoser.
 * Skipped with a message when Chromium is not installed.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PAGES_DIR, startFixtureServer, type FixtureServer } from '@earshot/fixtures';
import { createBaselineAgent } from '../src/core-agent.ts';
import { DEFAULT_MANIFEST_PATH, loadManifest, toBenchmarkCase } from '../src/manifest.ts';
import { createTaskLoader } from '../src/task.ts';
import { launchChromium } from '../src/axe-playwright.ts';

let skipReason = '';
try {
  const browser = await launchChromium();
  await browser.close();
} catch (err) {
  skipReason = (err as Error).message;
  console.warn(`baseline end-to-end tests skipped: ${skipReason}`);
}

describe.skipIf(skipReason !== '')('baseline agent end to end (no LLM)', () => {
  let server: FixtureServer;
  beforeAll(async () => {
    server = await startFixtureServer({ root: PAGES_DIR });
  });
  afterAll(async () => {
    await server.close();
  });

  async function runCase(id: string) {
    const { manifest, root } = await loadManifest(DEFAULT_MANIFEST_PATH);
    const found = manifest.cases.find((c) => c.id === id);
    if (!found) throw new Error(`no case ${id}`);
    const benchCase = toBenchmarkCase(found);
    const task = await createTaskLoader({ root, baseUrl: server.url })(benchCase);
    return createBaselineAgent().run({ benchCase, task, repeatIndex: 0 });
  }

  it('completes the clean contact form with 0 LLM requests', async () => {
    const r = await runCase('contact--clean');
    expect(r.status).toBe('completed');
    expect(r.usage.requests).toBe(0);
    expect(r.model).toBe('baseline-rules');
    // The perception firewall masks test data in every spoken line.
    const spoken = r.steps.flatMap((s) => s.observation.spoken).join('\n');
    expect(spoken).not.toContain('sam@example.com');
  }, 60_000);

  it('finds and fills a password field (the runner adds the missing role)', async () => {
    const r = await runCase('login--clean');
    expect(r.status).toBe('completed');
    const spoken = r.steps.flatMap((s) => s.observation.spoken);
    expect(spoken.some((l) => l.startsWith('password text, Password'))).toBe(true);
    expect(spoken.join('\n')).not.toContain('Sunflower-River-42');
  }, 60_000);

  it('gets stuck on unlabeled fields and reports unlabeled_input with WCAG links', async () => {
    const r = await runCase('contact--unlabeled-input');
    expect(r.status).not.toBe('completed');
    const finding = r.findings[0];
    expect(finding?.barrierType).toBe('unlabeled_input');
    expect(finding?.wcag).toEqual(['1.3.1', '3.3.2', '4.1.2']);
    expect(finding?.links.length).toBeGreaterThan(0);
  }, 60_000);
});
