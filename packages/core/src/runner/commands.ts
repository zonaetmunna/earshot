/**
 * Maps each screen-reader command to a plan the session can run.
 *
 * - `nav` plans run inside the page through the virtual screen reader.
 * - `input` plans run through Playwright's real keyboard and mouse (hybrid executor,
 *   DESIGN.md 3.3), on the element under the virtual cursor.
 *
 * This module is pure (no browser), so it is easy to unit test.
 */
import type { ElementListKind, PressKey, SrCommand } from '../types.ts';

/** Roles a real screen reader stops on with "next form field" (NVDA: F). */
export const FORM_FIELD_ROLES = [
  'textbox',
  // Added by the page helper: the virtual screen reader has no role for password inputs.
  'password text',
  'searchbox',
  'combobox',
  'listbox',
  'checkbox',
  'radio',
  'switch',
  'slider',
  'spinbutton',
] as const;

/** Landmark roles, as the virtual screen reader speaks them. */
export const LANDMARK_ROLES = [
  'banner',
  'complementary',
  'contentinfo',
  'form',
  'main',
  'navigation',
  'region',
  'search',
] as const;

/** What to look for when walking the page item by item. */
export interface RoleMatcher {
  roles: readonly string[];
  /** Roles that only count inside a form (for example buttons for "next form field"). */
  rolesInForm: readonly string[];
}

export type Direction = 'next' | 'previous';

/** Plans that run inside the page (see page-helpers.ts for the other side). */
export type NavPlan =
  | { op: 'step'; dir: Direction }
  | {
      op: 'perform';
      dir: Direction;
      command: string;
      notFound: string;
      /** A jump (not a search), so the cursor may move backwards. No wrap check. */
      jump?: boolean;
    }
  | { op: 'seek'; dir: Direction; match: RoleMatcher; notFound: string; maxMoves: number }
  | { op: 'list'; label: string; match: RoleMatcher; maxMoves: number }
  | { op: 'where' }
  | { op: 'top' };

/** Plans that use Playwright's real input. */
export type InputPlan =
  | { op: 'activate' }
  | { op: 'type'; text: string }
  | { op: 'key'; key: string }
  | { op: 'tab'; shift: boolean };

export type CommandPlan = { kind: 'nav'; plan: NavPlan } | { kind: 'input'; plan: InputPlan };

/** Composite walks stop after this many items (DESIGN.md 4.1). */
export const MAX_SEEK_MOVES = 300;
/** `list_elements` walks the whole page, up to this many items. */
export const MAX_LIST_MOVES = 3000;

const FORM_FIELD_MATCH: RoleMatcher = { roles: FORM_FIELD_ROLES, rolesInForm: ['button'] };
const BUTTON_MATCH: RoleMatcher = { roles: ['button', 'toggle button'], rolesInForm: [] };

const LIST_MATCH: Record<ElementListKind, { label: string; match: RoleMatcher }> = {
  headings: { label: 'headings', match: { roles: ['heading'], rolesInForm: [] } },
  links: { label: 'links', match: { roles: ['link'], rolesInForm: [] } },
  landmarks: { label: 'landmarks', match: { roles: LANDMARK_ROLES, rolesInForm: [] } },
  form_fields: { label: 'form fields', match: FORM_FIELD_MATCH },
};

/** Playwright key names for the agent's `press_key` keys. */
export const PLAYWRIGHT_KEYS: Readonly<Record<PressKey, string>> = {
  Enter: 'Enter',
  Escape: 'Escape',
  ArrowUp: 'ArrowUp',
  ArrowDown: 'ArrowDown',
  ArrowLeft: 'ArrowLeft',
  ArrowRight: 'ArrowRight',
  Space: 'Space',
  Home: 'Home',
  End: 'End',
};

function headingCommand(dir: Direction, level: number | undefined): string {
  const verb = dir === 'next' ? 'moveToNext' : 'moveToPrevious';
  return level === undefined ? `${verb}Heading` : `${verb}HeadingLevel${level}`;
}

function headingNotFound(dir: Direction, level: number | undefined): string {
  const what = level === undefined ? 'heading' : `heading at level ${level}`;
  return `no ${dir} ${what}`;
}

const nav = (plan: NavPlan): CommandPlan => ({ kind: 'nav', plan });
const input = (plan: InputPlan): CommandPlan => ({ kind: 'input', plan });

/** Build the plan for one command. Every `SrCommand` name is handled. */
export function planCommand(cmd: SrCommand): CommandPlan {
  switch (cmd.name) {
    case 'read_next':
      return nav({ op: 'step', dir: 'next' });
    case 'read_previous':
      return nav({ op: 'step', dir: 'previous' });
    case 'next_heading':
      return nav({
        op: 'perform',
        dir: 'next',
        command: headingCommand('next', cmd.level),
        notFound: headingNotFound('next', cmd.level),
      });
    case 'previous_heading':
      return nav({
        op: 'perform',
        dir: 'previous',
        command: headingCommand('previous', cmd.level),
        notFound: headingNotFound('previous', cmd.level),
      });
    case 'next_landmark':
      return nav({
        op: 'perform',
        dir: 'next',
        command: 'moveToNextLandmark',
        notFound: 'no next landmark',
      });
    case 'previous_landmark':
      return nav({
        op: 'perform',
        dir: 'previous',
        command: 'moveToPreviousLandmark',
        notFound: 'no previous landmark',
      });
    case 'next_link':
      return nav({
        op: 'perform',
        dir: 'next',
        command: 'moveToNextLink',
        notFound: 'no next link',
      });
    case 'previous_link':
      return nav({
        op: 'perform',
        dir: 'previous',
        command: 'moveToPreviousLink',
        notFound: 'no previous link',
      });
    case 'next_form_field':
      return nav({
        op: 'seek',
        dir: 'next',
        match: FORM_FIELD_MATCH,
        notFound: 'no next form field',
        maxMoves: MAX_SEEK_MOVES,
      });
    case 'previous_form_field':
      return nav({
        op: 'seek',
        dir: 'previous',
        match: FORM_FIELD_MATCH,
        notFound: 'no previous form field',
        maxMoves: MAX_SEEK_MOVES,
      });
    case 'next_button':
      return nav({
        op: 'seek',
        dir: 'next',
        match: BUTTON_MATCH,
        notFound: 'no next button',
        maxMoves: MAX_SEEK_MOVES,
      });
    case 'list_elements': {
      const { label, match } = LIST_MATCH[cmd.kind];
      return nav({ op: 'list', label, match, maxMoves: MAX_LIST_MOVES });
    }
    case 'where_am_i':
      return nav({ op: 'where' });
    case 'jump_to_error':
      return nav({
        op: 'perform',
        dir: 'next',
        command: 'jumpToErrorMessageElement',
        notFound: 'no error message for this item',
        jump: true,
      });
    case 'go_to_top':
      return nav({ op: 'top' });
    case 'press_tab':
      return input({ op: 'tab', shift: false });
    case 'press_shift_tab':
      return input({ op: 'tab', shift: true });
    case 'activate':
      return input({ op: 'activate' });
    case 'type_text':
      return input({ op: 'type', text: cmd.text });
    case 'press_key':
      return input({ op: 'key', key: PLAYWRIGHT_KEYS[cmd.key] });
  }
}
