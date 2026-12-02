import { describe, expect, it } from 'vitest';
import {
  CliUsageError,
  parseBenchOptions,
  parseReportOptions,
  parseRunOptions,
} from '../src/options.ts';

describe('parseRunOptions', () => {
  it('uses free local defaults', () => {
    const o = parseRunOptions(['a.yaml'], {});
    expect(o).toMatchObject({
      tasks: ['a.yaml'],
      provider: 'ollama',
      model: 'qwen3:4b-instruct',
      replay: false,
      out: '.earshot/runs',
      failOn: 'never',
      budget: {},
    });
    expect(o.apiKeyEnv).toBeUndefined();
  });

  it('converts numbers and picks the key env NAME for the provider', () => {
    const o = parseRunOptions(['a.yaml', 'b.yaml'], {
      provider: 'groq',
      maxSteps: '40',
      maxMinutes: '2.5',
      maxRequests: '30',
      repeats: '3',
    });
    expect(o.apiKeyEnv).toBe('GROQ_API_KEY');
    expect(o.model).toBe('llama-3.3-70b-versatile');
    expect(o.budget).toEqual({ maxSteps: 40, maxMinutes: 2.5, maxRequests: 30 });
    expect(o.repeats).toBe(3);
  });

  it('rejects bad values with a clear message', () => {
    expect(() => parseRunOptions(['a.yaml'], { maxSteps: '12abc' })).toThrow(
      '--max-steps must be a whole number',
    );
    expect(() => parseRunOptions(['a.yaml'], { maxSteps: '0' })).toThrow('greater than 0');
    expect(() => parseRunOptions(['a.yaml'], { repeats: '11' })).toThrow('10 or less');
    expect(() => parseRunOptions(['a.yaml'], { provider: 'openai' })).toThrow(
      '--provider must be one of',
    );
    expect(() => parseRunOptions(['a.yaml'], { baseUrl: 'localhost' })).toThrow('full URL');
    expect(() => parseRunOptions(['a.yaml'], { apiKeyEnv: 'sk-123' })).toThrow('env var NAME');
    expect(() => parseRunOptions([], {})).toThrow(CliUsageError);
  });

  it('refuses the fake provider outside tests', () => {
    expect(() => parseRunOptions(['a.yaml'], { provider: 'fake' })).toThrow('tests only');
  });
});

describe('parseReportOptions and parseBenchOptions', () => {
  it('defaults the report format to Markdown', () => {
    expect(parseReportOptions('run.json', {})).toEqual({ file: 'run.json', format: 'md' });
    expect(() => parseReportOptions('run.json', { format: 'html' })).toThrow('--format');
  });

  it('needs cases and results for bench', () => {
    expect(parseBenchOptions({ cases: 'c.json', results: 'r.jsonl' })).toEqual({
      mode: 'score',
      cases: 'c.json',
      results: 'r.jsonl',
      json: false,
    });
    expect(() => parseBenchOptions({ cases: 'c.json' })).toThrow('--results');
    expect(() => parseBenchOptions({})).toThrow('Nothing to do');
  });

  it('parses bench run mode', () => {
    expect(parseBenchOptions({ agent: ['baseline'], repeats: '2' })).toEqual({
      mode: 'run',
      agents: ['baseline'],
      axe: false,
      repeats: 2,
      filter: [],
      out: '.earshot/bench',
      json: false,
    });
    expect(() => parseBenchOptions({ agent: ['baseline'], cases: 'c.json' })).toThrow('Not both');
  });

  it('parses the run agent kind', () => {
    expect(parseRunOptions(['a.yaml'], {}).agent).toBe('llm');
    expect(parseRunOptions(['a.yaml'], { agent: 'baseline' }).agent).toBe('baseline');
    expect(() => parseRunOptions(['a.yaml'], { agent: 'robot' })).toThrow('--agent');
  });
});
