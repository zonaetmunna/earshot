/**
 * Integration tests: real Chromium + the virtual screen reader against small local pages
 * served by a local static server. Skipped (with a message) when Chromium is missing.
 * No network access and no LLM: the "agent" here is a fixed list of commands.
 */
import { fileURLToPath } from 'node:url';
import type { Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SrCommand, SrObservation, TaskSpec } from '../../types.ts';
import { isChromiumInstalled, launchChromium } from '../browser.ts';
import { createRuleDiagnoser } from '../diagnoser.ts';
import { PlaywrightJourneySession } from '../session.ts';
import { parseTaskYaml } from '../task-loader.ts';
import { startStaticServer } from './static-server.ts';
import type { StaticServer } from './static-server.ts';

const CHROMIUM = isChromiumInstalled();
if (!CHROMIUM) {
  console.warn(
    '[runner] Skipping browser integration tests: Chromium is not installed. ' +
      'Run `npx playwright install chromium` to enable them.',
  );
}

const FIXTURES = fileURLToPath(new URL('../test-fixtures', import.meta.url));
const TIMEOUT = 60_000;
const CANARIES = [
  'CANARY-COMMENT',
  'CANARY-CSS',
  'CANARY-DATA',
  'CANARY-HIDDEN',
  'CANARY-ARIA-HIDDEN',
];

const SUITE = CHROMIUM
  ? 'PlaywrightJourneySession (Chromium)'
  : 'PlaywrightJourneySession (SKIPPED: Chromium not installed; run npx playwright install chromium)';

describe.skipIf(!CHROMIUM)(SUITE, () => {
  let server: StaticServer;
  let browser: Browser;

  beforeAll(async () => {
    server = await startStaticServer(FIXTURES);
    browser = await launchChromium();
  }, TIMEOUT);

  afterAll(async () => {
    await browser?.close();
    await server?.close();
  });

  function task(page: string, extra = ''): TaskSpec {
    return parseTaskYaml(
      `
id: contact
goal: Send a message.
start_url: "${server.baseUrl}/${page}"
test_data: { name: "Sam Tester", email: "sam@example.com" }
success: { text_visible: "Thanks, we got your message" }
safety: { forbid_activate_names: ["Delete account"] }
${extra}`,
      {},
    );
  }

  async function open(page = 'form.html', extra = '') {
    const t = task(page, extra);
    const session = await PlaywrightJourneySession.create({ task: t, browser, settleMs: 50 });
    const first = await session.start(t.startUrl);
    return { session, first };
  }

  async function run(
    session: PlaywrightJourneySession,
    cmds: SrCommand[],
  ): Promise<SrObservation[]> {
    const out: SrObservation[] = [];
    for (const c of cmds) out.push(await session.perform(c));
    return out;
  }

  it(
    'speaks the title on load and reads item by item',
    async () => {
      const { session, first } = await open();
      try {
        expect(first).toEqual({ spoken: ['page loaded, Contact us'], event: 'page_loaded' });
        const obs = await run(session, [
          { name: 'read_next' },
          { name: 'read_next' },
          { name: 'read_next' },
          { name: 'read_previous' },
          { name: 'where_am_i' },
        ]);
        expect(obs.map((o) => o.spoken)).toEqual([
          ['banner'],
          ['navigation, Main'],
          ['link, Home'],
          ['navigation, Main'],
          ['navigation, Main'],
        ]);
      } finally {
        await session.close();
      }
    },
    TIMEOUT,
  );

  it(
    'navigates by headings, landmarks and links, and does not wrap around',
    async () => {
      const { session } = await open();
      try {
        const obs = await run(session, [
          { name: 'next_heading' },
          { name: 'next_heading', level: 2 },
          { name: 'next_heading' },
          { name: 'next_heading', level: 3 },
          { name: 'previous_heading' },
          { name: 'go_to_top' },
          { name: 'next_landmark' },
          { name: 'next_link' },
          { name: 'next_link' },
          { name: 'next_link' },
        ]);
        expect(obs).toEqual([
          { spoken: ['heading, Contact, level 1'] },
          { spoken: ['heading, Your message, level 2'] },
          { spoken: ['no next heading'], event: 'no_more_items' },
          { spoken: ['no next heading at level 3'], event: 'no_more_items' },
          { spoken: ['heading, Contact, level 1'] },
          { spoken: ['document'] },
          { spoken: ['banner'] },
          { spoken: ['link, Home'] },
          { spoken: ['link, Partner site'] },
          { spoken: ['no next link'], event: 'no_more_items' },
        ]);
        // After "no next link" the cursor is still on the last link.
        expect(await session.perform({ name: 'where_am_i' })).toEqual({
          spoken: ['link, Partner site'],
        });
      } finally {
        await session.close();
      }
    },
    TIMEOUT,
  );

  it(
    'lists elements without moving the cursor',
    async () => {
      const { session } = await open();
      try {
        const [headings, landmarks, fields, links, next] = await run(session, [
          { name: 'list_elements', kind: 'headings' },
          { name: 'list_elements', kind: 'landmarks' },
          { name: 'list_elements', kind: 'form_fields' },
          { name: 'list_elements', kind: 'links' },
          { name: 'read_next' },
        ]);
        expect(headings?.spoken).toEqual([
          '2 headings',
          'heading, Contact, level 1',
          'heading, Your message, level 2',
        ]);
        expect(landmarks?.spoken[0]).toBe('5 landmarks');
        expect(fields?.spoken).toEqual([
          '4 form fields',
          'textbox, Name',
          'textbox, Email',
          'checkbox, Send me news, not checked',
          'button, Send',
        ]);
        expect(links?.spoken).toEqual(['2 links', 'link, Home', 'link, Partner site']);
        expect(next?.spoken).toEqual(['banner']);
      } finally {
        await session.close();
      }
    },
    TIMEOUT,
  );

  it(
    'completes the contact journey with masked test data (scripted agent)',
    async () => {
      const { session } = await open();
      try {
        expect((await session.checkSuccess()).ok).toBe(false);
        const obs = await run(session, [
          { name: 'next_form_field' },
          { name: 'type_text', text: '{{name}}' },
          { name: 'next_form_field' },
          { name: 'type_text', text: '{{email}}' },
          { name: 'previous_form_field' },
          { name: 'next_form_field' },
          { name: 'next_form_field' },
          { name: 'activate' },
          { name: 'next_form_field' },
          { name: 'activate' },
        ]);
        expect(obs).toEqual([
          { spoken: ['textbox, Name'] },
          // Echo of the typed text, then the field with its new value.
          { spoken: ['{{name}}', 'textbox, Name, {{name}}'] },
          { spoken: ['textbox, Email'] },
          { spoken: ['{{email}}', 'textbox, Email, {{email}}'] },
          { spoken: ['textbox, Name, {{name}}'] },
          { spoken: ['textbox, Email, {{email}}'] },
          { spoken: ['checkbox, Send me news, not checked'] },
          // KNOWN LIMIT of @guidepup/virtual-screen-reader 0.33.0: it does not re-read a
          // native checkbox's state after a real click, so nothing new is spoken.
          // If a later version fixes this, expect 'checkbox, Send me news, checked'.
          { spoken: [] },
          { spoken: ['button, Send'] },
          { spoken: ['page loaded, Thanks'], event: 'page_loaded' },
        ]);
        expect(await session.checkSuccess()).toEqual({ ok: true, matched: [true] });
        const transcript = session.spoken().join('\n');
        expect(transcript).not.toContain('sam@example.com');
        expect(transcript).not.toContain('Sam Tester');
      } finally {
        await session.close();
      }
    },
    TIMEOUT,
  );

  it(
    'announces live regions after a real click, and handles Tab and keys',
    async () => {
      const { session } = await open();
      try {
        const obs = await run(session, [
          { name: 'next_button' },
          { name: 'next_button' },
          { name: 'activate' },
          { name: 'press_shift_tab' },
          { name: 'press_tab' },
          { name: 'press_key', key: 'Escape' },
          { name: 'type_text', text: 'hello' },
        ]);
        expect(obs).toEqual([
          { spoken: ['button, Send'] },
          { spoken: ['button, Save draft'] },
          { spoken: ['polite: Draft saved'] },
          { spoken: ['button, Send'] },
          { spoken: ['button, Save draft'] },
          { spoken: [] },
          { spoken: ['not an edit field'] },
        ]);
      } finally {
        await session.close();
      }
    },
    TIMEOUT,
  );

  it(
    'blocks forbidden names and other origins',
    async () => {
      const { session } = await open();
      try {
        const obs = await run(session, [
          { name: 'next_button' },
          { name: 'next_button' },
          { name: 'next_button' },
          { name: 'activate' },
          { name: 'go_to_top' },
          { name: 'next_link' },
          { name: 'next_link' },
          { name: 'activate' },
          { name: 'type_text', text: '{{phone}}' },
        ]);
        expect(obs[2]).toEqual({ spoken: ['button, Delete account'] });
        expect(obs[3]).toEqual({
          spoken: ['blocked by safety rule: "Delete account" may not be activated'],
          event: 'blocked_by_safety',
        });
        expect(obs[6]).toEqual({ spoken: ['link, Partner site'] });
        expect(obs[7]?.event).toBe('blocked_by_safety');
        expect(obs[7]?.spoken).toContain('blocked: that page is outside the allowed sites');
        expect(obs[8]).toEqual({ spoken: ['unknown test data: {{phone}}'] });
        expect(new URL((await session.collectFailureEvidence('test')).url).pathname).toBe(
          '/form.html',
        );
      } finally {
        await session.close();
      }
    },
    TIMEOUT,
  );

  it(
    'never lets hidden content, HTML or URLs reach the agent',
    async () => {
      const { session, first } = await open();
      try {
        const all: string[] = [...first.spoken];
        for (let i = 0; i < 40; i++) {
          const o = await session.perform({ name: 'read_next' });
          all.push(...o.spoken);
          if (o.event === 'no_more_items') break;
        }
        for (const kind of ['headings', 'links', 'landmarks', 'form_fields'] as const) {
          all.push(...(await session.perform({ name: 'list_elements', kind })).spoken);
        }
        const text = all.join('\n');
        expect(text).toContain('end of document');
        for (const canary of CANARIES) expect(text).not.toContain(canary);
        expect(text).not.toMatch(/<[a-z]|href=|class=|127\.0\.0\.1|https?:/i);
      } finally {
        await session.close();
      }
    },
    TIMEOUT,
  );

  it(
    'collects DOM evidence only after failure, then refuses agent commands',
    async () => {
      const { session } = await open('barrier.html');
      try {
        const obs = await run(session, [{ name: 'next_button' }, { name: 'go_to_top' }]);
        expect(obs[0]).toEqual({ spoken: ['no next button'], event: 'no_more_items' });
        // Walk to the fake "Join" button (a div), and try to activate it.
        let heard: string[] = [];
        for (let i = 0; i < 10 && !heard.includes('Join'); i++) {
          heard = (await session.perform({ name: 'read_next' })).spoken;
        }
        expect(heard).toEqual(['Join']);
        const steps = [
          {
            n: 1,
            action: { name: 'activate' as const },
            observation: await session.perform({ name: 'activate' }),
            ms: 1,
          },
          {
            n: 2,
            action: { name: 'activate' as const },
            observation: await session.perform({ name: 'activate' }),
            ms: 1,
          },
        ];
        const diagnoser = createRuleDiagnoser(session);
        const findings = await diagnoser.diagnose({
          task: task('barrier.html'),
          symptom: 'silent_control',
          steps,
          stuckStep: 1,
        });
        expect(findings[0]).toMatchObject({
          barrierType: 'div_as_button',
          wcag: ['2.1.1', '4.1.2'],
        });
        expect(findings[0]?.evidence.diagnoser?.domNote).toContain('<div>');
        expect(findings[0]?.evidence.diagnoser?.axe.map((a) => a.id)).toContain('label');
        await expect(session.perform({ name: 'read_next' })).rejects.toThrow(/journey has ended/);
      } finally {
        await session.close();
        await session.close(); // safe twice
      }
    },
    TIMEOUT,
  );
});
