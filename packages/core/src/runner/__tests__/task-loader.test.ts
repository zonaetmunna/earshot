import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TaskSpecError, expandEnv, loadTaskFile, parseTaskYaml } from '../task-loader.ts';

const YAML = `
id: contact-form
goal: "Send a message."
start_url: "\${BASE_URL}/contact"
test_data:
  email: "\${SECRET_TEST_EMAIL}"
  name: "\${TEST_NAME:-Sam Tester}"
success:
  any:
    - url_matches: "/contact/thanks"
    - text_visible: "Thanks"
safety:
  allowed_origins: ["\${BASE_URL}"]
  forbid_activate_names: ["Delete account"]
repeats: 3
`;

const ENV = { BASE_URL: 'http://localhost:4173', SECRET_TEST_EMAIL: 'sam@example.com' };

describe('expandEnv', () => {
  it('expands nested strings and records missing names', () => {
    const missing = new Set<string>();
    const out = expandEnv(
      { a: ['${X}', { b: '${Y:-dflt}' }], c: 3, d: '${Z}' },
      { X: 'x' },
      missing,
    );
    expect(out).toEqual({ a: ['x', { b: 'dflt' }], c: 3, d: '' });
    expect([...missing]).toEqual(['Z']);
  });
});

describe('parseTaskYaml', () => {
  it('returns a camelCase TaskSpec with env values and defaults', () => {
    const task = parseTaskYaml(YAML, ENV);
    expect(task).toMatchObject({
      id: 'contact-form',
      startUrl: 'http://localhost:4173/contact',
      testData: { email: 'sam@example.com', name: 'Sam Tester' },
      success: { mode: 'any' },
      maxSteps: 60,
      budget: { maxSteps: 60, maxMinutes: 5 },
      safety: {
        allowedOrigins: ['http://localhost:4173'],
        forbidActivateNames: ['Delete account'],
      },
      repeats: 3,
    });
  });

  it('names every missing environment variable', () => {
    const err = (() => {
      try {
        parseTaskYaml(YAML, {});
      } catch (e) {
        return e as TaskSpecError;
      }
      throw new Error('expected an error');
    })();
    expect(err).toBeInstanceOf(TaskSpecError);
    expect(err.problems.join('\n')).toMatch(/BASE_URL/);
    expect(err.problems.join('\n')).toMatch(/SECRET_TEST_EMAIL/);
    expect(err.problems.join('\n')).not.toMatch(/TEST_NAME/);
  });

  it('reports schema problems with their path', () => {
    const bad = YAML.replace('repeats: 3', 'repeats: 0\nmax_cost_usd: 1');
    expect(() => parseTaskYaml(bad, ENV)).toThrow(TaskSpecError);
    try {
      parseTaskYaml(bad, ENV);
    } catch (e) {
      const text = (e as TaskSpecError).problems.join('\n');
      expect(text).toMatch(/repeats/);
      expect(text).toMatch(/max_cost_usd/);
    }
  });

  it('rejects YAML syntax errors, non-mappings and relative start URLs', () => {
    expect(() => parseTaskYaml('id: [', ENV)).toThrow(/YAML syntax/);
    expect(() => parseTaskYaml('- a\n- b', ENV)).toThrow(/mapping/);
    expect(() => parseTaskYaml(YAML.replace('${BASE_URL}/contact', '/contact'), ENV)).toThrow(
      /absolute URL/,
    );
  });
});

describe('loadTaskFile', () => {
  let dir = '';
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'earshot-task-'));
    await writeFile(join(dir, 'task.yaml'), YAML);
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('reads and validates a file', async () => {
    const task = await loadTaskFile(join(dir, 'task.yaml'), ENV);
    expect(task.id).toBe('contact-form');
  });

  it('gives a clear error for a missing file', async () => {
    await expect(loadTaskFile(join(dir, 'nope.yaml'), ENV)).rejects.toThrow(/cannot read file/);
  });
});
