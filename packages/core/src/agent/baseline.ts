import { BASELINE_MODEL, EMPTY_USAGE, type AgentAction } from '../types.ts';
import type { AgentPolicy, Decision, PolicyContext } from './policy.ts';

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'your',
  'from',
  'that',
  'this',
  'into',
  'then',
  'find',
  'page',
  'form',
  'fill',
  'send',
  'make',
  'sure',
  'some',
  'there',
  'their',
  'what',
  'about',
  'using',
]);
const SUBMIT_WORDS = [
  'submit',
  'send',
  'continue',
  'sign',
  'log',
  'save',
  'buy',
  'pay',
  'next',
  'place',
  'search',
  'add',
  'yes',
  'confirm',
];
const TEXT_FIELD =
  /\b(edit|textbox|text field|password text|searchbox|search box|combobox|spinbutton|textarea|text area)\b/i;
/** Placeholder names that mean "what to search for". */
const SEARCH_NAMES = new Set(['query', 'q', 'search', 'term', 'search_term', 'searchTerm']);
/** A score this high (two goal words, or a goal word plus a form submit word) is good enough. */
const SURE_SCORE = 4;
const BUTTON = /\bbutton\b/i;

/** Words of a placeholder name: `first_name` / `firstName` -> ["first", "name"]. */
export function nameWords(name: string): string[] {
  return name
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 0);
}

export function goalWords(goal: string): string[] {
  const words = goal
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !STOP_WORDS.has(w));
  return [...new Set(words)];
}

/** A control's line without its state, so "expanded" and "not expanded" are the same control. */
export function controlKey(line: string): string {
  return line.replace(/,\s*(not )?(expanded|collapsed|checked|pressed|selected)\b/gi, '').trim();
}

/** Looser match for a later round: the last word of the name (`strong_password` -> "password"). */
function matchLastWord(spoken: string, names: readonly string[]): string | undefined {
  const text = spoken.toLowerCase();
  return names.find((n) => {
    const last = nameWords(n).at(-1);
    return last !== undefined && last.length >= 4 && text.includes(last);
  });
}

/** Pick the placeholder whose words all appear in the spoken field line. */
export function matchPlaceholder(spoken: string, names: readonly string[]): string | undefined {
  const text = spoken.toLowerCase();
  const scored = names
    .map((n) => ({ n, words: nameWords(n) }))
    .filter(({ words }) => words.length > 0 && words.every((w) => text.includes(w)))
    .sort((a, b) => b.words.length - a.words.length);
  return scored[0]?.n;
}

type Phase = 'fill' | 'scan' | 'goto' | 'after';
type Move = 'next_button' | 'next_link';

/** A control heard while scanning: how to reach it again from the top, and its line. */
interface Candidate {
  move: Move;
  /** 1 = the first control of this kind after `go_to_top`. */
  ordinal: number;
  line: string;
}

/** Words that mean "close this", which the baseline avoids unless the goal asks for them. */
const AVOID = /\b(close|dismiss|menu|previous|back|skip)\b/i;
/** Most rounds of "fill, find the best control, activate" before saying done. */
const MAX_ROUNDS = 3;

/** Score a control line against the goal. 0 means "not a candidate". */
export function scoreControl(line: string, goal: readonly string[], formMode: boolean): number {
  const text = line.toLowerCase();
  const goalHits = goal.filter((w) => text.includes(w)).length;
  const submitHit = SUBMIT_WORDS.some((w) => text.includes(w)) ? 1 : 0;
  if (goalHits === 0 && submitHit === 0) return 0;
  const avoid = AVOID.test(text) && !goal.some((w) => AVOID.test(w)) ? 2 : 0;
  return goalHits * 2 + submitHit * (formMode ? 2 : 1) - avoid;
}

/**
 * Rule-based agent, no LLM. A benchmark baseline ("how far do simple rules get?") and a
 * deterministic agent for tests.
 *
 * Each round it (1) fills fields whose spoken label matches a placeholder name, (2) scans
 * the buttons (and links, when there is no test data) from the top, (3) goes back to the
 * best match for the goal and activates it. The loop stops the run as soon as the success
 * check holds; otherwise the baseline tries up to 3 rounds (for multi-step forms and
 * confirm dialogs), then says done.
 */
export class BaselineAgent implements AgentPolicy {
  readonly provider = 'fake' as const;
  readonly model = BASELINE_MODEL;
  private phase: Phase | undefined;
  private readonly typed = new Set<string>();
  private pendingType: string | undefined;
  private scanMoves: Move[] = [];
  private seen = new Map<Move, number>();
  private candidates: Candidate[] = [];
  private target: Candidate | undefined;
  private moved = 0;
  private round = 0;
  private readonly activated = new Set<string>();
  /** Pressed controls that have a state (expanded, checked...). Pressing again undoes them. */
  private readonly toggles = new Set<string>();
  /**
   * Scanning and then going back to a control hears it twice per round, so allow one more
   * repeat than the default before calling it a loop.
   */
  readonly stuckConfig = { loopRepeats: 4 } as const;

  decide(ctx: PolicyContext): Promise<Decision> {
    return Promise.resolve({ kind: 'action', action: this.next(ctx), usage: { ...EMPTY_USAGE } });
  }

  private formMode(ctx: PolicyContext): boolean {
    return ctx.placeholders.length > 0;
  }

  private next(ctx: PolicyContext): AgentAction {
    this.phase ??= this.formMode(ctx) ? 'fill' : this.startScan(ctx);
    const obs = ctx.lastObservation;
    const line = obs.spoken.join(' ');
    const end = obs.event === 'no_more_items';

    switch (this.phase) {
      case 'fill': {
        if (this.pendingType !== undefined) {
          const text = `{{${this.pendingType}}}`;
          this.typed.add(this.pendingType);
          this.pendingType = undefined;
          return { name: 'type_text', text };
        }
        const lastName = ctx.steps.at(-1)?.action.name;
        if (lastName === 'next_form_field' && !end && TEXT_FIELD.test(line)) {
          const left = ctx.placeholders.filter((p) => !this.typed.has(p));
          const match =
            matchPlaceholder(line, left) ??
            (/\bsearch/i.test(line) ? left.find((p) => SEARCH_NAMES.has(p)) : undefined) ??
            (this.round > 0 ? matchLastWord(line, left) : undefined);
          if (match !== undefined) {
            this.pendingType = match;
            return this.next(ctx);
          }
        }
        const allTyped = ctx.placeholders.every((p) => this.typed.has(p));
        if (
          allTyped &&
          lastName === 'next_form_field' &&
          !end &&
          BUTTON.test(line) &&
          this.isSure(ctx, line)
        ) {
          return this.activateHere(line);
        }
        if (end || allTyped) {
          this.phase = this.startScan(ctx);
          return { name: 'go_to_top' };
        }
        return { name: 'next_form_field' };
      }

      case 'scan':
        return this.scan(ctx);

      case 'goto':
        return this.goto();

      case 'after':
        return this.afterActivate(ctx, line);
    }
  }

  private startScan(ctx: PolicyContext): Phase {
    // Forms: the first round looks for the submit button only. Later rounds also follow
    // links (for example "open the first result" after a search).
    this.scanMoves =
      this.formMode(ctx) && this.round === 0 ? ['next_button'] : ['next_link', 'next_button'];
    this.seen = new Map();
    this.candidates = [];
    return 'scan';
  }

  /** Walk every control of each kind once, from the top, and remember the good ones. */
  private scan(ctx: PolicyContext): AgentAction {
    const move = this.scanMoves[0];
    if (move === undefined) return this.choose(ctx);
    const last = ctx.steps.at(-1);
    const obs = ctx.lastObservation;
    if (last?.action.name === move) {
      if (obs.event === 'no_more_items') {
        this.scanMoves.shift();
        return this.scanMoves.length > 0 ? { name: 'go_to_top' } : this.choose(ctx);
      }
      const ordinal = (this.seen.get(move) ?? 0) + 1;
      this.seen.set(move, ordinal);
      const line = obs.spoken.join(' ');
      const kindOk = move === 'next_link' || BUTTON.test(line);
      if (kindOk) {
        this.candidates.push({ move, ordinal, line });
        // Clearly right: press it now instead of coming back (coming back looks like a loop).
        if (this.isSure(ctx, line)) return this.activateHere(line);
      }
    }
    return { name: move };
  }

  private isSure(ctx: PolicyContext, line: string): boolean {
    if (this.activated.has(controlKey(line))) return false;
    return scoreControl(line, goalWords(ctx.goal), this.formMode(ctx)) >= SURE_SCORE;
  }

  private activateHere(line: string): AgentAction {
    const key = controlKey(line);
    this.activated.add(key);
    if (key !== line.trim()) this.toggles.add(key);
    this.round++;
    this.phase = 'after';
    return { name: 'activate' };
  }

  /** Pick the best candidate and go back to it. */
  private choose(ctx: PolicyContext): AgentAction {
    const goal = goalWords(ctx.goal);
    const form = this.formMode(ctx);
    let best: Candidate | undefined;
    let bestScore = 0;
    for (const c of this.candidates) {
      // Prefer controls not pressed before. "Next step" or "Next slide" may be right again,
      // but pressing a toggle (expanded, checked) again would undo it.
      const key = controlKey(c.line);
      const pressed = this.activated.has(key);
      if (pressed && !form && this.toggles.has(key)) continue;
      const score = scoreControl(c.line, goal, form) - (pressed ? 1 : 0);
      if (score > bestScore) {
        best = c;
        bestScore = score;
      }
    }
    if (!best) {
      return this.round > 0
        ? { name: 'done', summary: 'Activated the best control I found and nothing else fits.' }
        : this.giveUp(form ? 'no submit button found' : 'no link or button matches the goal');
    }
    // At the end of a scan the cursor stays on the last control, so press it right there.
    const lastOfKind = this.candidates.filter((c) => c.move === best.move).at(-1);
    const lastMove = ctx.steps.at(-1)?.action.name;
    if (best === lastOfKind && best === this.candidates.at(-1) && lastMove === best.move) {
      return this.activateHere(best.line);
    }
    this.target = best;
    this.moved = 0;
    this.phase = 'goto';
    return { name: 'go_to_top' };
  }

  private goto(): AgentAction {
    const t = this.target;
    if (!t) return this.giveUp('lost the control I was looking for');
    if (this.moved < t.ordinal) {
      this.moved++;
      return { name: t.move };
    }
    return this.activateHere(t.line);
  }

  /** The success check did not stop the run, so the task needs more. Try another round. */
  private afterActivate(ctx: PolicyContext, line: string): AgentAction {
    if (this.round >= MAX_ROUNDS) {
      return { name: 'done', summary: `Activated the control and heard: ${line || 'nothing'}` };
    }
    const untyped = ctx.placeholders.some((p) => !this.typed.has(p));
    this.phase = untyped ? 'fill' : this.startScan(ctx);
    return { name: 'go_to_top' };
  }

  private giveUp(reason: string): AgentAction {
    return { name: 'give_up', reason, where: 'end of page' };
  }
}
