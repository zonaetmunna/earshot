import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import {
  AgentActionSchema,
  BARRIER_TYPES,
  BARRIER_WCAG,
  DISCLAIMER,
  EMPTY_USAGE,
  REPORT_SCHEMA_ID,
  ReportSchema,
  SR_COMMAND_NAMES,
  SrCommandSchema,
  TaskSpecYamlSchema,
  isSrCommand,
  stepCost,
} from '../src/index.ts';

const taskYaml = `
id: contact-form
goal: "Find the contact form and send a message."
start_url: "http://localhost:4173/contact.html"
test_data: { name: "Sam Tester", email: "sam@example.com" }
success:
  any:
    - url_matches: "/contact/thanks"
    - text_visible: "Thanks, we got your message"
budget: { max_steps: 40 }
safety:
  forbid_activate_names: ["Delete account"]
repeats: 3
`;

describe('TaskSpecYamlSchema', () => {
  it('parses YAML into a camelCase TaskSpec with defaults', () => {
    const task = TaskSpecYamlSchema.parse(parse(taskYaml));
    expect(task.startUrl).toBe('http://localhost:4173/contact.html');
    expect(task.maxSteps).toBe(40);
    expect(task.budget).toEqual({ maxSteps: 40, maxMinutes: 5 });
    expect(task.success.mode).toBe('any');
    expect(task.success.conditions[1]).toEqual({
      kind: 'text_visible',
      text: 'Thanks, we got your message',
    });
    expect(task.safety.allowedOrigins).toEqual([]);
    expect(task.repeats).toBe(3);
  });

  it('accepts a single success condition', () => {
    const task = TaskSpecYamlSchema.parse({
      id: 'a',
      goal: 'g',
      start_url: 'http://x',
      success: { selector_exists: '#done' },
    });
    expect(task.success).toEqual({
      mode: 'all',
      conditions: [{ kind: 'selector_exists', selector: '#done' }],
    });
  });

  it('rejects unknown keys', () => {
    const r = TaskSpecYamlSchema.safeParse({
      id: 'a',
      goal: 'g',
      start_url: 'http://x',
      success: { url_matches: '/x' },
      surprise: true,
    });
    expect(r.success).toBe(false);
  });
});

describe('commands', () => {
  it('lists every screen-reader command name', () => {
    expect(SR_COMMAND_NAMES).toContain('next_form_field');
    expect(SR_COMMAND_NAMES).not.toContain('done');
  });

  it('validates tool-call arguments', () => {
    expect(SrCommandSchema.safeParse({ name: 'next_heading', level: 2 }).success).toBe(true);
    expect(SrCommandSchema.safeParse({ name: 'next_heading', level: 9 }).success).toBe(false);
    expect(SrCommandSchema.safeParse({ name: 'press_key', key: 'F5' }).success).toBe(false);
  });

  it('separates SR commands from meta commands', () => {
    const done = AgentActionSchema.parse({ name: 'done', summary: 'sent' });
    const next = AgentActionSchema.parse({ name: 'read_next' });
    expect(isSrCommand(done)).toBe(false);
    expect(isSrCommand(next)).toBe(true);
  });

  it('counts list_elements as 3 steps', () => {
    expect(stepCost({ name: 'list_elements', kind: 'headings' })).toBe(3);
    expect(stepCost({ name: 'activate' })).toBe(1);
  });
});

describe('WCAG mapping', () => {
  it('has an entry for every barrier type', () => {
    for (const b of BARRIER_TYPES) expect(BARRIER_WCAG[b]).toBeDefined();
  });
});

describe('ReportSchema', () => {
  it('accepts a minimal valid report', () => {
    const now = new Date().toISOString();
    const report = {
      schema: REPORT_SCHEMA_ID,
      generatedAt: now,
      tool: { name: 'earshot', version: '0.0.0' },
      provider: 'fake',
      model: 'scripted',
      usage: EMPTY_USAGE,
      disclaimer: DISCLAIMER,
      journeys: [
        {
          taskId: 'contact-form',
          goal: 'Send a message',
          verdict: 'stuck',
          repeats: { total: 1, completed: 0, stuckSamePlace: 1 },
          findings: [],
          runs: [
            {
              taskId: 'contact-form',
              repeatIndex: 0,
              status: 'stuck',
              provider: 'fake',
              model: 'scripted',
              modelFallback: false,
              steps: [
                {
                  n: 1,
                  action: { name: 'read_next' },
                  observation: { spoken: ['Contact, heading, level 1'] },
                  ms: 12,
                },
              ],
              findings: [],
              usage: EMPTY_USAGE,
              success: { ok: false, matched: [false] },
              startedAt: now,
              finishedAt: now,
            },
          ],
        },
      ],
    };
    expect(ReportSchema.parse(report).journeys[0]?.verdict).toBe('stuck');
  });
});
