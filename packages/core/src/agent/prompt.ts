import type { AgentStep, LlmMessage, SrObservation } from '../types.ts';
import { maskSecrets } from './mask.ts';
import { summariseOlderSteps, type AgentMemory } from './memory.ts';

/** Stable system prompt (first in the request, so providers can cache it). */
export const SYSTEM_PROMPT = [
  'You are an experienced blind screen-reader user. You cannot see the screen.',
  'You only know what the screen reader says to you.',
  '',
  'Rules:',
  '- Call exactly ONE tool each turn. Do not write a plain text answer.',
  '- Never invent items you have not heard.',
  '- For test data, type {{placeholders}}, for example {{email}}. You never see the real values.',
  '- Call done only when you HEARD a confirmation that the task is finished.',
  '- Call give_up if you are stuck. Say why and where.',
  '',
  'Strategy tips:',
  '- Jump by headings and landmarks first to learn the page.',
  '- To fill a form, use next_form_field, then type_text. Then find the button with next_button and activate it.',
  '- After you activate something, read on (read_next) or check where you are, to hear what changed.',
  '- If an error may be shown, try jump_to_error.',
].join('\n');

export interface PromptInput {
  goal: string;
  testData: Readonly<Record<string, string>>;
  memory: AgentMemory;
  /** Spoken lines from `start()`. */
  startObservation: SrObservation;
  steps: readonly AgentStep[];
  stepsUsed: number;
  maxSteps: number;
  /** How many recent steps to show in full. */
  windowSize: number;
  /** A problem with the model's last reply, shown once. */
  problem?: string;
}

function quote(lines: readonly string[]): string {
  return lines.length === 0 ? '(silence)' : lines.map((l) => `"${l}"`).join(' ');
}

function stepLine(s: AgentStep): string {
  const { name, ...args } = s.action;
  const argText = Object.keys(args).length > 0 ? ` ${JSON.stringify(args)}` : '';
  const event = s.observation.event ? ` [${s.observation.event.replace(/_/g, ' ')}]` : '';
  if (name === 'note') return `#${s.n} note${argText}`;
  return `#${s.n} ${name}${argText} -> ${quote(s.observation.spoken)}${event}`;
}

/**
 * The per-turn user message: goal, placeholders, memory, progress and the last N steps.
 * Only spoken text goes in. Never DOM, URLs or cursor keys. Secrets are masked again.
 */
export function buildUserPrompt(input: PromptInput): string {
  const names = Object.keys(input.testData);
  const out: string[] = [`Task: ${input.goal}`];
  out.push(
    names.length > 0
      ? `Test data you can type: ${names.map((n) => `{{${n}}}`).join(', ')}.`
      : 'There is no test data for this task.',
  );
  if (input.memory.notes.length > 0) {
    out.push('', 'Your notes:', ...input.memory.notes.map((n) => `- ${n}`));
  }
  if (input.memory.headings.length > 0) {
    out.push(
      '',
      `Headings heard on this page: ${input.memory.headings.map((h) => `"${h}"`).join(', ')}`,
    );
  }
  const older = input.steps.slice(0, Math.max(0, input.steps.length - input.windowSize));
  const recent = input.steps.slice(older.length);
  const summary = summariseOlderSteps(older);
  if (summary !== undefined) out.push('', `Earlier: ${summary}`);
  out.push(
    '',
    `Progress: step ${input.stepsUsed} of ${input.maxSteps}.`,
    '',
    'What the screen reader said:',
  );
  if (older.length === 0) out.push(`#0 start -> ${quote(input.startObservation.spoken)}`);
  for (const s of recent) out.push(stepLine(s));
  if (input.problem !== undefined) out.push('', `Problem with your last reply: ${input.problem}`);
  out.push('', 'What do you do next? Call one tool.');
  return maskSecrets(out.join('\n'), input.testData);
}

export function buildMessages(input: PromptInput): LlmMessage[] {
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: buildUserPrompt(input) },
  ];
}
