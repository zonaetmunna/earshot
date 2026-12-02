import type { AgentStep, SrCommandName, Symptom } from '../types.ts';

export interface StuckConfig {
  /** Same cursor + same phrase this many times ... */
  loopRepeats: number;
  /** ... within this many steps = loop. */
  loopWindow: number;
  /** Tab / next this many times ... */
  trapMoves: number;
  /** ... and the cursor stays inside this many items = possible focus trap. */
  trapMaxItems: number;
  /** This many steps with no new phrase and no new page = no progress. */
  noProgressSteps: number;
  /** `activate` this many times on the same item with nothing new = silent control. */
  silentActivates: number;
}

export const DEFAULT_STUCK_CONFIG: StuckConfig = {
  loopRepeats: 3,
  loopWindow: 12,
  trapMoves: 8,
  trapMaxItems: 4,
  noProgressSteps: 10,
  silentActivates: 2,
};

/** Commands that move forward through the page (what a focus trap catches). */
const MOVES: ReadonlySet<SrCommandName> = new Set<SrCommandName>([
  'press_tab',
  'press_shift_tab',
  'read_next',
  'next_heading',
  'next_landmark',
  'next_link',
  'next_form_field',
  'next_button',
]);

/**
 * Commands that jump to a fixed place. Hearing "document" again after `go_to_top` is a
 * restart, not a loop, so these never count as repeats.
 */
const RESETS: ReadonlySet<SrCommandName> = new Set<SrCommandName>(['go_to_top']);

interface Seen {
  step: AgentStep;
  /** Did this step say something we had not heard before, or load a page? */
  novel: boolean;
}

function phraseKey(step: AgentStep): string {
  return `${step.cursorKey ?? '?'}|${step.observation.spoken.join('\n')}`;
}

/**
 * Stuck detector (DESIGN.md 3.6). Feed it each screen-reader step in order.
 * It sees cursor keys and spoken text only; it never reads the page.
 */
export class StuckDetector {
  private readonly cfg: StuckConfig;
  private readonly heard = new Set<string>();
  private readonly history: Seen[] = [];

  constructor(cfg: Partial<StuckConfig> = {}) {
    this.cfg = { ...DEFAULT_STUCK_CONFIG, ...cfg };
  }

  /** Add the spoken lines from `start()` so they do not count as new later. */
  prime(spoken: readonly string[]): void {
    for (const l of spoken) this.heard.add(l);
  }

  /** Record one step. Returns a symptom if the agent looks stuck. */
  observe(step: AgentStep): Symptom | undefined {
    const newLines = step.observation.spoken.filter((l) => !this.heard.has(l));
    for (const l of newLines) this.heard.add(l);
    const novel = newLines.length > 0 || step.observation.event === 'page_loaded';
    this.history.push({ step, novel });
    return this.silentControl() ?? this.repeatedState() ?? this.focusTrap() ?? this.noProgress();
  }

  /** The step where the trouble starts: the last step that brought new information. */
  stuckStep(): number {
    for (let i = this.history.length - 1; i >= 0; i--) {
      const h = this.history[i];
      if (h?.novel) return h.step.n;
    }
    return this.history[0]?.step.n ?? 0;
  }

  private silentControl(): Symptom | undefined {
    const last = this.history.at(-1);
    if (!last || last.step.action.name !== 'activate' || last.novel) return undefined;
    const key = last.step.cursorKey;
    if (key === undefined) return undefined;
    const silent = this.history
      .slice(-this.cfg.loopWindow)
      .filter((h) => h.step.action.name === 'activate' && h.step.cursorKey === key && !h.novel);
    return silent.length >= this.cfg.silentActivates ? 'silent_control' : undefined;
  }

  /** Same place + same phrase N times in the window: a loop, or a focus trap if we were only moving. */
  private repeatedState(): Symptom | undefined {
    const last = this.history.at(-1);
    if (!last || RESETS.has(last.step.action.name as SrCommandName)) return undefined;
    const key = phraseKey(last.step);
    const win = this.history.slice(-this.cfg.loopWindow);
    const hits = win.filter(
      (h) => phraseKey(h.step) === key && !RESETS.has(h.step.action.name as SrCommandName),
    );
    if (hits.length < this.cfg.loopRepeats) return undefined;
    const firstHit = win.findIndex((h) => phraseKey(h.step) === key);
    const span = win.slice(firstHit);
    const onlyMoves = span.every(
      (h) =>
        MOVES.has(h.step.action.name as SrCommandName) && h.step.observation.event === undefined,
    );
    const items = new Set(span.map((h) => h.step.cursorKey));
    if (onlyMoves && items.size >= 2 && items.size <= this.cfg.trapMaxItems)
      return 'possible_focus_trap';
    return 'loop';
  }

  private focusTrap(): Symptom | undefined {
    const n = this.cfg.trapMoves;
    if (this.history.length < n) return undefined;
    const recent = this.history.slice(-n);
    const allMoves = recent.every(
      (h) =>
        MOVES.has(h.step.action.name as SrCommandName) &&
        h.step.observation.event === undefined &&
        h.step.cursorKey !== undefined,
    );
    if (!allMoves) return undefined;
    const items = new Set(recent.map((h) => h.step.cursorKey));
    return items.size <= this.cfg.trapMaxItems ? 'possible_focus_trap' : undefined;
  }

  private noProgress(): Symptom | undefined {
    const n = this.cfg.noProgressSteps;
    if (this.history.length < n) return undefined;
    return this.history.slice(-n).some((h) => h.novel) ? undefined : 'no_progress';
  }
}
