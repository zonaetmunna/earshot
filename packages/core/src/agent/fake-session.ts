import type { JourneySession, SrCommand, SrObservation, SuccessResult } from '../types.ts';

/** One item on a fake page, as a screen reader would speak it. */
export interface FakeItem {
  spoken: string;
  role: 'heading' | 'link' | 'textbox' | 'checkbox' | 'button' | 'text' | 'landmark';
  level?: number;
  /** Not reachable with Tab when false. Default: links, fields and buttons are. */
  focusable?: boolean;
  /** What happens on `activate`. */
  onActivate?: (s: FakeState) => { say?: string[]; goto?: string } | void;
}

export interface FakePage {
  title: string;
  items: FakeItem[];
  /** Items Tab cycles through (indexes). Default: all focusable items in order. Use it to build a focus trap. */
  tabOrder?: number[];
}

export interface FakeState {
  page: string;
  cursor: number;
  /** Typed text by `page:index`. Placeholders stay unexpanded. */
  values: Record<string, string>;
  flags: Record<string, boolean>;
}

export interface FakeSessionOptions {
  pages: Record<string, FakePage>;
  start: string;
  /** The success check (the runner's job in real life). */
  success: (s: FakeState) => boolean;
}

const FIELD_ROLES = new Set(['textbox', 'checkbox']);

/**
 * A tiny in-memory "page" that speaks like a screen reader. For agent tests only:
 * no browser, fully deterministic.
 */
export class FakeJourneySession implements JourneySession {
  readonly state: FakeState;
  readonly performed: SrCommand[] = [];
  private readonly log: string[] = [];
  private readonly opts: FakeSessionOptions;
  closed = 0;

  constructor(opts: FakeSessionOptions) {
    this.opts = opts;
    this.state = { page: opts.start, cursor: -1, values: {}, flags: {} };
  }

  private get page(): FakePage {
    const p = this.opts.pages[this.state.page];
    if (!p) throw new Error(`fake session: no page "${this.state.page}"`);
    return p;
  }

  private say(spoken: string[], event?: SrObservation['event']): SrObservation {
    this.log.push(...spoken);
    return event ? { spoken, event } : { spoken };
  }

  private load(page: string, extra: string[] = []): SrObservation {
    this.state.page = page;
    this.state.cursor = -1;
    return this.say([...extra, `page loaded, ${this.page.title}`], 'page_loaded');
  }

  start(_url: string): Promise<SrObservation> {
    return Promise.resolve(this.load(this.opts.start));
  }

  private moveTo(pred: (it: FakeItem) => boolean, dir: 1 | -1): SrObservation {
    const items = this.page.items;
    for (let i = this.state.cursor + dir; i >= 0 && i < items.length; i += dir) {
      const it = items[i];
      if (it && pred(it)) {
        this.state.cursor = i;
        return this.say([it.spoken]);
      }
    }
    return this.say([], 'no_more_items');
  }

  private tab(dir: 1 | -1): SrObservation {
    const items = this.page.items;
    const order =
      this.page.tabOrder ??
      items
        .map((it, i) => ({ it, i }))
        .filter(
          ({ it }) => it.focusable ?? ['link', 'textbox', 'checkbox', 'button'].includes(it.role),
        )
        .map(({ i }) => i);
    if (order.length === 0) return this.say([], 'no_more_items');
    const pos = order.indexOf(this.state.cursor);
    const next =
      pos < 0 ? (dir === 1 ? 0 : order.length - 1) : (pos + dir + order.length) % order.length;
    this.state.cursor = order[next] ?? 0;
    return this.say([items[this.state.cursor]?.spoken ?? '']);
  }

  perform(cmd: SrCommand): Promise<SrObservation> {
    this.performed.push(cmd);
    return Promise.resolve(this.run(cmd));
  }

  private run(cmd: SrCommand): SrObservation {
    const current = this.page.items[this.state.cursor];
    switch (cmd.name) {
      case 'read_next':
        return this.moveTo(() => true, 1);
      case 'read_previous':
        return this.moveTo(() => true, -1);
      case 'next_heading':
      case 'previous_heading':
        return this.moveTo(
          (it) => it.role === 'heading' && (cmd.level === undefined || it.level === cmd.level),
          cmd.name === 'next_heading' ? 1 : -1,
        );
      case 'next_landmark':
      case 'previous_landmark':
        return this.moveTo((it) => it.role === 'landmark', cmd.name === 'next_landmark' ? 1 : -1);
      case 'next_link':
      case 'previous_link':
        return this.moveTo((it) => it.role === 'link', cmd.name === 'next_link' ? 1 : -1);
      case 'next_form_field':
      case 'previous_form_field':
        return this.moveTo(
          (it) => FIELD_ROLES.has(it.role),
          cmd.name === 'next_form_field' ? 1 : -1,
        );
      case 'next_button':
        return this.moveTo((it) => it.role === 'button', 1);
      case 'list_elements': {
        const role = {
          headings: 'heading',
          links: 'link',
          landmarks: 'landmark',
          form_fields: 'textbox',
        }[cmd.kind];
        return this.say(this.page.items.filter((it) => it.role === role).map((it) => it.spoken));
      }
      case 'where_am_i':
        return this.say(current ? [current.spoken] : [`${this.page.title}`]);
      case 'press_tab':
        return this.tab(1);
      case 'press_shift_tab':
        return this.tab(-1);
      case 'activate': {
        if (!current) return this.say([]);
        const r = current.onActivate?.(this.state);
        if (r?.goto !== undefined) return this.load(r.goto, r.say);
        return this.say(r?.say ?? []);
      }
      case 'type_text':
        if (!current || current.role !== 'textbox') return this.say([]);
        this.state.values[`${this.state.page}:${this.state.cursor}`] = cmd.text;
        return this.say([cmd.text]);
      case 'press_key':
        if (cmd.key === 'Enter' && current?.onActivate) return this.run({ name: 'activate' });
        return this.say([]);
      case 'jump_to_error':
        return this.say([], 'no_more_items');
      case 'go_to_top':
        this.state.cursor = -1;
        return this.say([`top, ${this.page.title}`]);
    }
  }

  spoken(): readonly string[] {
    return this.log;
  }

  close(): Promise<void> {
    this.closed++;
    return Promise.resolve();
  }

  cursorKey(): string {
    return `${this.state.page}:${this.state.cursor}`;
  }

  checkSuccess(): Promise<SuccessResult> {
    const ok = this.opts.success(this.state);
    return Promise.resolve({ ok, matched: [ok] });
  }
}
