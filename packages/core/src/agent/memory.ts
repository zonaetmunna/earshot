import type { AgentStep, SrObservation } from '../types.ts';

export const MAX_NOTES = 15;
const MAX_HEADINGS = 30;

/**
 * What the agent remembers, built from spoken text only (DESIGN.md 4.3):
 * its own notes, a page map of headings heard, and page titles.
 */
export class AgentMemory {
  readonly notes: string[] = [];
  readonly headings: string[] = [];
  readonly pages: string[] = [];
  private readonly maxNotes: number;

  constructor(maxNotes = MAX_NOTES) {
    this.maxNotes = maxNotes;
  }

  addNote(text: string): void {
    this.notes.push(text.trim().slice(0, 200));
    while (this.notes.length > this.maxNotes) this.notes.shift();
  }

  /** Update the page map from one observation. A new page clears the heading list. */
  observe(obs: SrObservation): void {
    if (obs.event === 'page_loaded') {
      this.headings.length = 0;
      const title = obs.spoken[0];
      if (title !== undefined) this.pages.push(title);
    }
    for (const line of obs.spoken) {
      if (/\bheading\b/i.test(line) && !this.headings.includes(line)) {
        this.headings.push(line);
        if (this.headings.length > MAX_HEADINGS) this.headings.shift();
      }
    }
  }
}

/** A short rule-based summary of steps that fell out of the prompt window. */
export function summariseOlderSteps(steps: readonly AgentStep[]): string | undefined {
  if (steps.length === 0) return undefined;
  const counts = new Map<string, number>();
  const typed: string[] = [];
  const activated: string[] = [];
  let lastSpoken = '';
  for (const s of steps) {
    counts.set(s.action.name, (counts.get(s.action.name) ?? 0) + 1);
    if (s.action.name === 'type_text') typed.push(s.action.text);
    if (s.action.name === 'activate' && lastSpoken !== '') activated.push(lastSpoken);
    const spoken = s.observation.spoken.at(-1);
    if (spoken !== undefined) lastSpoken = spoken;
  }
  const first = steps[0]?.n ?? 0;
  const last = steps.at(-1)?.n ?? 0;
  const parts = [
    `Steps ${first}-${last}: ${[...counts].map(([k, v]) => `${k} x${v}`).join(', ')}.`,
  ];
  if (typed.length > 0) parts.push(`You typed: ${typed.join(', ')}.`);
  if (activated.length > 0)
    parts.push(
      `You activated: ${activated
        .slice(-5)
        .map((a) => `"${a}"`)
        .join(', ')}.`,
    );
  return parts.join(' ');
}
