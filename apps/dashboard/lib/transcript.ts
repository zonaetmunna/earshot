/** Turns agent steps into items for the transcript view and the audio replay. */
import type { AgentStep, JourneyResult } from './contract.ts';
import { actionLabel } from './format.ts';

export interface ReplayItem {
  n: number;
  command: string;
  spoken: string[];
  /** A system event, like "no more items", shown and read in plain words. */
  event?: string;
  stuck: boolean;
}

const EVENT_TEXT: Readonly<Record<string, string>> = {
  page_loaded: 'page loaded',
  no_more_items: 'no more items',
  blocked_by_safety: 'blocked by a safety rule',
  not_testable: 'not testable',
};

/** The step where the run got stuck: the first finding's step, if any. */
export function stuckStep(run: Pick<JourneyResult, 'findings'>): number | undefined {
  const steps = run.findings.map((f) => f.step);
  return steps.length > 0 ? Math.min(...steps) : undefined;
}

export function toReplayItems(run: Pick<JourneyResult, 'steps' | 'findings'>): ReplayItem[] {
  const stuck = stuckStep(run);
  return run.steps.map((s: AgentStep) => {
    const item: ReplayItem = {
      n: s.n,
      command: actionLabel(s.action),
      spoken: s.observation.spoken,
      stuck: s.n === stuck,
    };
    const ev = s.observation.event;
    if (ev) item.event = EVENT_TEXT[ev] ?? ev;
    return item;
  });
}

/**
 * The text read aloud for one step. With `withCommand`, the command is read first
 * (like a narrator); without it, only what the screen reader said.
 */
export function utteranceText(item: ReplayItem, withCommand: boolean): string {
  const heard =
    item.spoken.length > 0 ? item.spoken.join('. ') : item.event ? `(${item.event})` : '(silence)';
  return withCommand ? `Step ${item.n}. ${item.command}. Heard: ${heard}` : heard;
}

export function stuckIndex(items: ReplayItem[]): number {
  return items.findIndex((i) => i.stuck);
}
