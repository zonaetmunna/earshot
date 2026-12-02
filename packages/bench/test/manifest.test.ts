import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BARRIER_WCAG } from '@earshot/core';
import { FIXTURE_BARRIER_WCAG } from '@earshot/fixtures';
import {
  DEFAULT_MANIFEST_PATH,
  filterCases,
  loadManifest,
  parseManifest,
  toBenchmarkCase,
} from '../src/manifest.ts';
import { createTaskLoader, expandVars, parseTaskYaml } from '../src/task.ts';

describe('the real manifest', () => {
  it('loads, validates and has at least 20 flows', async () => {
    const { manifest, root } = await loadManifest();
    expect(manifest.flows).toBeGreaterThanOrEqual(20);
    expect(new Set(manifest.cases.map((c) => c.flow)).size).toBe(manifest.flows);
    expect(root).toMatch(/apps\/fixtures$/);
  });

  it('has a task file for every case that parses into a TaskSpec', async () => {
    const { manifest, root } = await loadManifest();
    const load = createTaskLoader({ root, baseUrl: 'http://127.0.0.1:4173/' });
    for (const c of manifest.cases) {
      const task = await load(toBenchmarkCase(c));
      expect(task.id).toBe(c.id);
      expect(task.startUrl).toBe(`http://127.0.0.1:4173/${c.page}`);
      expect(task.success.conditions.length).toBeGreaterThan(0);
      expect(task.safety.allowedOrigins).toEqual(['http://127.0.0.1:4173']);
    }
  });

  it('uses the same WCAG table as core', () => {
    expect(FIXTURE_BARRIER_WCAG).toEqual(BARRIER_WCAG);
  });
});

describe('parseManifest', () => {
  const good = {
    schema: 'earshot.bench-manifest/v1',
    description: 'x',
    flows: 1,
    cases: [
      {
        id: 'a--clean',
        flow: 'a',
        variant: 'clean',
        title: 'A',
        page: 'flows/a.html?variant=clean',
        taskFile: 'tasks/a--clean.yaml',
        completable: true,
        expected: 'completable',
        barriers: [],
        axeHypothesis: [],
      },
      {
        id: 'a--trap',
        flow: 'a',
        variant: 'trap',
        title: 'A trap',
        page: 'flows/a.html?variant=trap',
        taskFile: 'tasks/a--trap.yaml',
        completable: false,
        expected: 'blocked',
        barriers: [{ type: 'focus_trap', kind: 'blocking', wcag: ['2.1.2'] }],
        axeHypothesis: [],
      },
    ],
  };
  const clone = () => structuredClone(good);

  it('accepts a valid manifest', () => {
    expect(parseManifest(good).cases).toHaveLength(2);
  });

  it('rejects duplicate ids', () => {
    const m = clone();
    m.cases[1]!.id = 'a--clean';
    expect(() => parseManifest(m)).toThrow(/duplicate case id/);
  });

  it('rejects a blocked case without a blocking barrier', () => {
    const m = clone();
    m.cases[1]!.barriers[0]!.kind = 'degrading';
    expect(() => parseManifest(m)).toThrow(/completable/);
  });

  it('rejects wrong WCAG numbers', () => {
    const m = clone();
    m.cases[1]!.barriers[0]!.wcag = ['4.1.2'];
    expect(() => parseManifest(m)).toThrow(/WCAG for focus_trap/);
  });

  it('rejects unknown keys and a wrong schema id', () => {
    expect(() => parseManifest({ ...clone(), extra: 1 })).toThrow(/invalid manifest/);
    expect(() => parseManifest({ ...clone(), schema: 'v0' })).toThrow(/invalid manifest/);
  });

  it('gives a clear error for a missing file', async () => {
    await expect(loadManifest(resolve('/nope/manifest.json'))).rejects.toThrow(
      /cannot read manifest/,
    );
  });

  it('converts a case to the contract type', () => {
    const c = toBenchmarkCase(parseManifest(good).cases[1]!);
    expect(Object.keys(c).sort()).toEqual(
      ['barriers', 'completable', 'flow', 'id', 'taskFile', 'variant'].sort(),
    );
  });

  it('filters cases by id', () => {
    const cases = parseManifest(good).cases;
    expect(filterCases(cases, [])).toHaveLength(2);
    expect(filterCases(cases, ['trap']).map((c) => c.id)).toEqual(['a--trap']);
  });
});

describe('task loading', () => {
  it('expands variables and fails on unknown ones', () => {
    expect(expandVars('${A}/x/${B}', { A: '1', B: '2' })).toBe('1/x/2');
    expect(() => expandVars('${MISSING}', {})).toThrow(/MISSING/);
  });

  it('validates the YAML with the core schema', async () => {
    const text = await readFile(
      resolve(DEFAULT_MANIFEST_PATH, '..', 'tasks/signup--clean.yaml'),
      'utf8',
    );
    const task = parseTaskYaml(text, { BASE_URL: 'http://x' });
    expect(task.testData['strong_password']).toBe('Sunflower-River-42');
    expect(task.repeats).toBe(3);
    expect(() => parseTaskYaml('id: Bad Id\n', {})).toThrow(/invalid task/);
  });
});
