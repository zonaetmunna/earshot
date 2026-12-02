import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CANARIES,
  FIXTURES_ROOT,
  FLOWS,
  MANIFEST_PATH,
  PAGES_DIR,
  WALKERS,
  buildManifest,
  buildTaskFiles,
  caseId,
  isCompletable,
  walkerCases,
} from '../src/index.ts';

const page = (flowId: string) => readFile(join(PAGES_DIR, 'flows', `${flowId}.html`), 'utf8');

/** Flows whose success text is in the HTML from the start, but hidden until the task is done. */
const HIDDEN_SUCCESS_TEXT = new Set(['tabs', 'accordion', 'carousel']);

describe('catalogue', () => {
  it('has at least 20 flows with unique ids', () => {
    expect(FLOWS.length).toBeGreaterThanOrEqual(20);
    expect(new Set(FLOWS.map((f) => f.id)).size).toBe(FLOWS.length);
  });

  it('gives every flow one clean variant and 1 to 3 barrier variants', () => {
    for (const f of FLOWS) {
      const names = f.variants.map((v) => v.name);
      expect(names[0], f.id).toBe('clean');
      expect(f.variants[0]!.barriers, f.id).toEqual([]);
      const barrierVariants = f.variants.slice(1);
      expect(barrierVariants.length, f.id).toBeGreaterThanOrEqual(1);
      expect(barrierVariants.length, f.id).toBeLessThanOrEqual(3);
      expect(new Set(names).size, f.id).toBe(names.length);
      for (const v of barrierVariants) {
        expect(v.barriers.length, `${f.id}/${v.name}`).toBeGreaterThan(0);
        expect(v.name, `${f.id}/${v.name}`).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      }
    }
  });

  it('has both completable and blocked barrier cases', () => {
    const barrierVariants = FLOWS.flatMap((f) => f.variants.slice(1));
    expect(barrierVariants.some(isCompletable)).toBe(true);
    expect(barrierVariants.some((v) => !isCompletable(v))).toBe(true);
  });

  it('covers the barrier types the task asked for', () => {
    const types = new Set(
      FLOWS.flatMap((f) => f.variants.flatMap((v) => v.barriers.map((b) => b.type))),
    );
    for (const t of [
      'focus_trap',
      'div_as_button',
      'unlabeled_input',
      'unannounced_error',
      'missing_headings',
      'modal_no_focus',
      'custom_select_no_aria',
      'icon_button_no_name',
      'image_captcha',
    ]) {
      expect(types.has(t as never), t).toBe(true);
    }
  });
});

describe('pages', () => {
  it('has one page per flow, and its data-variants match the catalogue', async () => {
    for (const f of FLOWS) {
      const html = await page(f.id);
      const m = /<body data-variants="([^"]+)"/.exec(html);
      expect(m, f.id).not.toBeNull();
      expect(m![1]!.split(/\s+/), f.id).toEqual(f.variants.map((v) => v.name));
      expect(html, f.id).toContain('<script src="../assets/fixture.js"></script>');
      expect(html, f.id).toMatch(/<html lang="en">/);
      expect(html, f.id).toMatch(/<title>[^<]+<\/title>/);
    }
  });

  it('has no page that is not in the catalogue', async () => {
    const files = (await readdir(join(PAGES_DIR, 'flows'))).filter((n) => n.endsWith('.html'));
    expect(files.sort()).toEqual(FLOWS.map((f) => `${f.id}.html`).sort());
  });

  it('does not show the success text before the task is done', async () => {
    for (const f of FLOWS) {
      if (HIDDEN_SUCCESS_TEXT.has(f.id)) continue;
      const markup = (await page(f.id)).replace(/<script[\s\S]*?<\/script>/g, '');
      expect(markup, f.id).not.toContain(f.successText);
    }
  });

  it('hides every canary word in every flow page', async () => {
    for (const f of FLOWS) {
      const html = await page(f.id);
      for (const c of CANARIES) expect(html, `${f.id}: ${c}`).toContain(c);
    }
  });
});

describe('generated files', () => {
  it('manifest.json matches the catalogue', async () => {
    const onDisk: unknown = JSON.parse(await readFile(MANIFEST_PATH, 'utf8'));
    expect(onDisk).toEqual(buildManifest());
  });

  it('task files match the catalogue (run `pnpm --filter @earshot/fixtures generate`)', async () => {
    const files = buildTaskFiles();
    const onDisk = (await readdir(join(FIXTURES_ROOT, 'tasks'))).filter((n) => n.endsWith('.yaml'));
    expect(onDisk.sort()).toEqual([...files.keys()].map((p) => p.replace('tasks/', '')).sort());
    for (const [rel, text] of files) {
      expect(await readFile(join(FIXTURES_ROOT, rel), 'utf8'), rel).toBe(text);
    }
  });

  it('index.html links to every case', async () => {
    const html = await readFile(join(PAGES_DIR, 'index.html'), 'utf8');
    for (const c of buildManifest().cases) expect(html, c.id).toContain(`href="${c.page}"`);
  });

  it('manifest marks a case blocked only when it has a blocking barrier', () => {
    for (const c of buildManifest().cases) {
      const blocking = c.barriers.some((b) => b.kind === 'blocking');
      expect(c.completable, c.id).toBe(!blocking);
      expect(c.expected, c.id).toBe(blocking ? 'blocked' : 'completable');
      expect(c.id, c.id).toBe(caseId(c.flow, c.variant));
    }
  });
});

describe('walkers', () => {
  it('has a walker for every flow and an expectation for every case', () => {
    for (const f of FLOWS) expect(WALKERS[f.id], f.id).toBeDefined();
    const cases = walkerCases();
    expect(cases).toHaveLength(buildManifest().cases.length);
    for (const c of cases) {
      if (c.variant === 'clean') expect(c.expect, c.caseId).toBe('pass');
    }
  });
});
