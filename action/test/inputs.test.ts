import { describe, expect, it } from 'vitest';
import { cliArgs, cliEnv } from '../src/index.ts';
import { inputEnvName, readInputs } from '../src/inputs.ts';

const base = { INPUT_BASE_URL: 'https://preview.example.com' };

describe('baseline agent input', () => {
  it('runs the CLI with --agent baseline and no provider', () => {
    const i = readInputs({ ...base, INPUT_AGENT: 'baseline' });
    const args = cliArgs(i, ['/w/tasks/a.yaml'], '/w/out');
    expect(args).toContain('--agent');
    expect(args).not.toContain('--provider');
    expect(() => readInputs({ ...base, INPUT_AGENT: 'robot' })).toThrow();
  });
});

describe('readInputs', () => {
  it('uses free, safe defaults', () => {
    expect(readInputs(base)).toEqual({
      baseUrl: 'https://preview.example.com',
      tasks: ['tasks/*.yaml'],
      agent: 'llm',
      provider: 'github-models',
      replay: false,
      failOn: 'never',
      comment: true,
      commentId: 'default',
    });
    expect(inputEnvName('fail-on')).toBe('INPUT_FAIL_ON');
  });

  it('reads every provider setting', () => {
    const i = readInputs({
      ...base,
      INPUT_TASKS: 'tasks/a.yaml\ntasks/b/*.yaml',
      INPUT_PROVIDER: 'groq',
      INPUT_MODEL: 'llama-3.3-70b-versatile',
      INPUT_API_KEY: 'secret',
      INPUT_MAX_REQUESTS: '40',
      INPUT_REPLAY: 'true',
      INPUT_FAIL_ON: 'blocker',
      INPUT_COMMENT: 'false',
    });
    expect(i).toMatchObject({
      tasks: ['tasks/a.yaml', 'tasks/b/*.yaml'],
      provider: 'groq',
      apiKey: 'secret',
      maxRequests: 40,
      replay: true,
      failOn: 'blocker',
      comment: false,
    });
  });

  it('rejects bad inputs with a clear message', () => {
    expect(() => readInputs({})).toThrow('"base-url" is required');
    expect(() => readInputs({ INPUT_BASE_URL: 'example.com' })).toThrow('http://');
    expect(() => readInputs({ ...base, INPUT_PROVIDER: 'openai' })).toThrow(
      '"provider" must be one of',
    );
    expect(() => readInputs({ ...base, INPUT_FAIL_ON: 'sometimes' })).toThrow('"fail-on"');
    expect(() => readInputs({ ...base, INPUT_MAX_STEPS: 'ten' })).toThrow('whole number');
    expect(() => readInputs({ ...base, INPUT_REPLAY: 'maybe' })).toThrow('true or false');
  });
});

describe('CLI call', () => {
  it('never puts the API key on the command line', () => {
    const i = readInputs({
      ...base,
      INPUT_PROVIDER: 'gemini',
      INPUT_API_KEY: 'sk-secret',
      INPUT_MAX_STEPS: '30',
    });
    const args = cliArgs(i, ['/w/tasks/a.yaml'], '/w/.earshot/runs');
    expect(args.join(' ')).not.toContain('sk-secret');
    expect(args).toEqual([
      'run',
      '/w/tasks/a.yaml',
      '--base-url',
      'https://preview.example.com',
      '--provider',
      'gemini',
      '--out',
      '/w/.earshot/runs',
      '--json',
      '--fail-on',
      'never',
      '--api-key-env',
      'EARSHOT_API_KEY',
      '--max-steps',
      '30',
    ]);
    expect(cliEnv(i, {}).EARSHOT_API_KEY).toBe('sk-secret');
  });

  it('gives GitHub Models the workflow token', () => {
    const i = readInputs({ ...base, INPUT_GITHUB_TOKEN: 'ghs_x' });
    expect(cliEnv(i, {}).GITHUB_TOKEN).toBe('ghs_x');
  });
});
