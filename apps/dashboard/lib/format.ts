/** Labels and small formatters shared by the dashboard pages. Pure functions only. */
import type { AgentAction, JourneyReport, JourneyResult, LlmUsage } from './contract.ts';

export type Verdict = JourneyReport['verdict'];

export const VERDICT_TEXT: Readonly<Record<Verdict, string>> = {
  completed: 'Completed',
  stuck: 'Stuck',
  flaky: 'Flaky',
  error: 'Error',
  not_testable: 'Not testable',
};

export function verdictText(j: Pick<JourneyReport, 'verdict' | 'repeats'>): string {
  if (j.verdict === 'flaky') {
    return `Flaky (${j.repeats.total - j.repeats.completed} of ${j.repeats.total} stuck)`;
  }
  return VERDICT_TEXT[j.verdict];
}

export const RUN_STATUS_TEXT: Readonly<Record<JourneyResult['status'], string>> = {
  completed: 'Completed',
  stuck: 'Stuck',
  false_completion: 'Said done, but not done',
  budget_exhausted: 'Out of budget',
  error: 'Error',
  not_testable: 'Not testable',
};

/** `div_as_button` -> `Div as button`. */
export function humanise(id: string): string {
  const text = id.replaceAll('_', ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** A short, readable label for one agent action. */
export function actionLabel(a: AgentAction): string {
  switch (a.name) {
    case 'type_text':
      return `Type "${a.text}"`;
    case 'press_key':
      return `Press ${a.key}`;
    case 'list_elements':
      return `List ${a.kind.replaceAll('_', ' ')}`;
    case 'next_heading':
    case 'previous_heading':
      return a.level ? `${humanise(a.name)} (level ${a.level})` : humanise(a.name);
    case 'note':
      return `Note: ${a.text}`;
    case 'done':
      return `Done: ${a.summary}`;
    case 'give_up':
      return `Give up: ${a.reason}`;
    default:
      return humanise(a.name);
  }
}

export function totalTokens(u: LlmUsage): number {
  return u.inputTokens + u.outputTokens;
}

const dateFormat = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'UTC',
});

export function formatDate(iso: string): string {
  return `${dateFormat.format(new Date(iso))} UTC`;
}

export function percent(n: number | null): string {
  return n === null ? 'not measured' : `${Math.round(n * 100)}%`;
}
