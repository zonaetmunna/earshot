import { describe, expect, it } from 'vitest';
import { SR_COMMAND_NAMES, SrCommandSchema } from '../../types.ts';
import type { SrCommand } from '../../types.ts';
import { VSR_GLOBAL, virtualScreenReaderScript, wrapBrowserBundle } from '../browser-bundle.ts';
import { PLAYWRIGHT_KEYS, planCommand } from '../commands.ts';
import {
  UnknownPlaceholderError,
  createMasker,
  hashCursorKey,
  pageLoadedPhrase,
  substitutePlaceholders,
  toObservation,
} from '../perception.ts';
import { createOriginGuard, forbiddenActivateMatch } from '../safety.ts';
import { checkSuccess, urlMatches } from '../success.ts';
import type { SuccessProbe } from '../success.ts';

/** One valid example of every command, so we can check that each one has a plan. */
const EXAMPLES: Record<string, SrCommand> = {
  list_elements: { name: 'list_elements', kind: 'headings' },
  type_text: { name: 'type_text', text: '{{email}}' },
  press_key: { name: 'press_key', key: 'Escape' },
};

describe('browser bundle wrapper', () => {
  it('turns the ES module export into a global assignment inside a function', () => {
    const out = wrapBrowserBundle(
      'var a=1;class jo{};var X$=new jo;export{jo as Virtual,X$ as virtual};\n//# x',
    );
    expect(out).not.toMatch(/export\s*\{/);
    expect(out).toContain(`globalThis.${VSR_GLOBAL} = { Virtual: jo, virtual: X$ };`);
    expect(out.startsWith('(function () {')).toBe(true);
    expect(out.trimEnd().endsWith('})();')).toBe(true);
  });

  it('fails clearly when the bundle shape changes', () => {
    expect(() => wrapBrowserBundle('var a = 1;')).toThrow(/no export statement/);
    expect(() => wrapBrowserBundle('export{a as b};')).toThrow(/Virtual and virtual/);
  });

  it('wraps the real installed bundle', () => {
    const script = virtualScreenReaderScript();
    expect(script).toContain(`globalThis.${VSR_GLOBAL} = {`);
    expect(script.length).toBeGreaterThan(100_000);
  });
});

describe('command plans', () => {
  it('has a plan for every screen-reader command', () => {
    for (const name of SR_COMMAND_NAMES) {
      const cmd = EXAMPLES[name] ?? SrCommandSchema.parse({ name });
      expect(planCommand(cmd), name).toBeDefined();
    }
  });

  it('uses the virtual screen reader for navigation and real input for actions', () => {
    expect(planCommand({ name: 'read_next' })).toEqual({
      kind: 'nav',
      plan: { op: 'step', dir: 'next' },
    });
    expect(planCommand({ name: 'activate' })).toEqual({ kind: 'input', plan: { op: 'activate' } });
    expect(planCommand({ name: 'press_shift_tab' })).toEqual({
      kind: 'input',
      plan: { op: 'tab', shift: true },
    });
    expect(planCommand({ name: 'type_text', text: 'hi' })).toEqual({
      kind: 'input',
      plan: { op: 'type', text: 'hi' },
    });
  });

  it('maps heading levels to the level commands', () => {
    const plan = planCommand({ name: 'previous_heading', level: 2 });
    expect(plan).toMatchObject({
      plan: { command: 'moveToPreviousHeadingLevel2', notFound: 'no previous heading at level 2' },
    });
    expect(planCommand({ name: 'next_heading' })).toMatchObject({
      plan: { command: 'moveToNextHeading' },
    });
  });

  it('builds composite walks for form fields and buttons', () => {
    const plan = planCommand({ name: 'next_form_field' });
    expect(plan.kind).toBe('nav');
    if (plan.kind === 'nav' && plan.plan.op === 'seek') {
      expect(plan.plan.match.roles).toContain('textbox');
      expect(plan.plan.match.rolesInForm).toEqual(['button']);
      expect(plan.plan.maxMoves).toBe(300);
    } else {
      throw new Error('expected a seek plan');
    }
    expect(planCommand({ name: 'jump_to_error' })).toMatchObject({ plan: { jump: true } });
  });

  it('maps every press_key key to a Playwright key', () => {
    expect(planCommand({ name: 'press_key', key: 'Space' })).toEqual({
      kind: 'input',
      plan: { op: 'key', key: 'Space' },
    });
    expect(Object.keys(PLAYWRIGHT_KEYS)).toHaveLength(9);
  });
});

describe('perception firewall', () => {
  const data = { email: 'sam@example.com', name: 'Sam Tester', zip: '12' };

  it('substitutes placeholders on the runner side', () => {
    expect(substitutePlaceholders('{{email}} / {{ name }}', data)).toBe(
      'sam@example.com / Sam Tester',
    );
  });

  it('rejects unknown placeholders with their names', () => {
    expect(() => substitutePlaceholders('{{phone}} {{fax}}', data)).toThrow(
      UnknownPlaceholderError,
    );
    try {
      substitutePlaceholders('{{phone}}', data);
    } catch (err) {
      expect((err as UnknownPlaceholderError).names).toEqual(['phone']);
    }
  });

  it('masks test-data values in spoken lines, longest first', () => {
    const mask = createMasker({ first: 'Sam', full: 'Sam Tester' });
    expect(mask('textbox, Name, Sam Tester')).toBe('textbox, Name, {{full}}');
    expect(mask('Hello Sam')).toBe('Hello {{first}}');
  });

  it('masks short values only as whole words', () => {
    const mask = createMasker(data);
    expect(mask('zip 12, total 120')).toBe('zip {{zip}}, total 120');
  });

  it('builds observations with spoken lines only', () => {
    const obs = toObservation(
      ['  textbox,   Email, sam@example.com ', '', 'button'],
      createMasker(data),
      'page_loaded',
    );
    expect(obs).toEqual({ spoken: ['textbox, Email, {{email}}', 'button'], event: 'page_loaded' });
    expect(Object.keys(toObservation(['a'], (l) => l))).toEqual(['spoken']);
  });

  it('speaks the page title on load, and says when there is none', () => {
    expect(pageLoadedPhrase(' Shop  cart ')).toBe('page loaded, Shop cart');
    expect(pageLoadedPhrase('')).toBe('page loaded, untitled page');
  });

  it('hashes cursor keys to an opaque short string', () => {
    const k = hashCursorKey('1|0.1.2|button, Send');
    expect(k).toMatch(/^[0-9a-f]{16}$/);
    expect(k).not.toContain('Send');
  });
});

describe('safety guard', () => {
  it('allows the start origin and listed origins only', () => {
    const allowed = createOriginGuard('http://localhost:4173/shop/', {
      allowedOrigins: ['https://cdn.test/assets'],
      forbidActivateNames: [],
    });
    expect(allowed('http://localhost:4173/api/cart')).toBe(true);
    expect(allowed('https://cdn.test/app.js')).toBe(true);
    expect(allowed('https://evil.test/')).toBe(false);
    expect(allowed('http://localhost:9999/')).toBe(false);
    expect(allowed('data:text/plain,hi')).toBe(true);
    expect(allowed('not a url')).toBe(false);
  });

  it('allows everything with "*"', () => {
    const allowed = createOriginGuard('http://a.test/', {
      allowedOrigins: ['*'],
      forbidActivateNames: [],
    });
    expect(allowed('https://b.test/')).toBe(true);
  });

  it('matches forbidden names case-insensitively', () => {
    expect(forbiddenActivateMatch('button, PAY   now', ['Pay now'])).toBe('Pay now');
    expect(forbiddenActivateMatch('button, Send', ['Pay now'])).toBeUndefined();
    expect(forbiddenActivateMatch('', ['Pay now'])).toBeUndefined();
    expect(forbiddenActivateMatch('button, Send', [' '])).toBeUndefined();
  });
});

describe('success checker', () => {
  const probe = (url: string, text: string, count = 0): SuccessProbe => ({
    url: () => url,
    visibleText: () => Promise.resolve(text),
    selectorCount: () => Promise.resolve(count),
  });

  it('supports plain text, glob and regex URL patterns', () => {
    expect(urlMatches('http://x.test/contact/thanks?id=1', '/contact/thanks')).toBe(true);
    expect(urlMatches('http://x.test/order/42/done', '/order/*/done')).toBe(true);
    expect(urlMatches('http://x.test/order/42/done', 're:/order/\\d+/done$')).toBe(true);
    expect(urlMatches('http://x.test/contact', '/contact/thanks')).toBe(false);
  });

  it('handles any and all modes', async () => {
    const conditions = [
      { kind: 'url_matches', pattern: '/thanks' },
      { kind: 'text_visible', text: 'Thanks,  we got it' },
    ] as const;
    const p = probe('http://x.test/form', 'Thanks, we got it\n');
    expect(await checkSuccess({ mode: 'any', conditions: [...conditions] }, p)).toEqual({
      ok: true,
      matched: [false, true],
    });
    expect(await checkSuccess({ mode: 'all', conditions: [...conditions] }, p)).toEqual({
      ok: false,
      matched: [false, true],
    });
  });

  it('counts a throwing condition as not met, and an empty check as failed', async () => {
    const p: SuccessProbe = {
      ...probe('http://x', ''),
      selectorCount: () => Promise.reject(new Error('bad selector')),
    };
    expect(
      await checkSuccess(
        { mode: 'all', conditions: [{ kind: 'selector_exists', selector: '##' }] },
        p,
      ),
    ).toEqual({ ok: false, matched: [false] });
    expect((await checkSuccess({ mode: 'any', conditions: [] }, p)).ok).toBe(false);
    expect(
      (
        await checkSuccess(
          { mode: 'all', conditions: [{ kind: 'selector_exists', selector: 'p' }] },
          probe('http://x', '', 2),
        )
      ).ok,
    ).toBe(true);
  });
});
